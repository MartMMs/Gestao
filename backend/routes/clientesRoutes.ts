import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { getUsuario, usuarioEhSupervisor, usuarioGerenciaAgenda, verificarSupervisorToken, verificarToken } from '../auth';
import { HttpError, responderErro, type Notificar } from '../lib/http';
import { NOME_CLIENTE_REMOVIDO, clienteComMesmoNome, mensagemNomeDuplicado, travarNomeCliente } from '../lib/clientes';
import { transacaoComTravas, travarChave } from '../lib/transacao';
import { clientesComAcessoSaude, prepararCliente, registrarListaComSaude } from '../lib/privacidade';
import { registrarAuditoria } from '../lib/auditoria';
import {
  CODIGO_ANAMNESE_OBRIGATORIA,
  MENSAGEM_ANAMNESE_OBRIGATORIA,
  MENSAGEM_FICHA_TOTEM_RESERVADA,
  atualizarSomenteFichaJson,
  forjaFichaDoTotem,
  temFichaAnamnese,
} from '../../shared/anamnese';
import { getEmpresaConfig } from '../services/configService';
import { gravarFichaNoAto } from '../services/formularioService';
import { alertasVigentes } from '../../shared/formularioAnamnese';
import { formatarDataHoraBR as formatarDataHora } from '../../shared/datasBR';
import { MAX_LINHAS_IMPORTACAO, MENSAGEM_EMAIL_INVALIDO, emailValido, lerDataNascimento, erroNomeCliente, lerCliente, limparTexto, validarImportacao, type DadosCliente } from '../../shared/clientes';
import { LIMITE_OBSERVACAO, MENSAGEM_CPF_INVALIDO, MENSAGEM_TELEFONE_INVALIDO, apenasDigitos, cpfValido, normalizarNome, normalizarTelefone, normalizarTexto, telefoneValido, valorMascarado } from '../../shared/validadores';


export function createClientesRouter(notificar: Notificar) {
  const router = Router();

  router.get('/clientes', verificarToken, async (req, res) => {
    try {
      // Recepção e supervisão veem a carteira toda (agendam para qualquer cliente); o profissional, só os clientes
      // que atende ou já atendeu (minimização de dados da LGPD)
      const clientes = await prisma.cliente.findMany({
        where: {
          removidoEm: null,
          // Mesmo critério do agendamento (resolverCliente): cancelado ou falta não conta como cliente do profissional
          ...(usuarioGerenciaAgenda(req) ? {} : {
            agendamentos: { some: { colaboradorId: getUsuario(req)?.id ?? '', status: { in: ['scheduled', 'completed'] } } },
          }),
        },
        orderBy: { nome: 'asc' },
      });
      const buscaRaw = typeof req.query.q === 'string'
        ? req.query.q
        : (typeof req.query.busca === 'string' ? req.query.busca : '');
      const buscaNorm = normalizarTexto(buscaRaw);
      const buscaDigitos = apenasDigitos(buscaRaw);
      const supervisor = usuarioEhSupervisor(req);
      const gerencia = usuarioGerenciaAgenda(req);

      const filtrados = buscaNorm
        ? clientes.filter((c) => {
            if (normalizarTexto(c.nome).includes(buscaNorm)) return true;
            // Colaborador só pesquisa pelo nome: nunca por CPF, telefone ou código (impede oráculo de dados mascarados)
            if (!gerencia) return false;
            if (c.codigo && `#${c.codigo}`.includes(buscaNorm)) return true;
            if (buscaDigitos && c.telefone && apenasDigitos(c.telefone).includes(buscaDigitos)) return true;
            if (!supervisor) return false;
            if (buscaDigitos && c.cpf && apenasDigitos(c.cpf).includes(buscaDigitos)) return true;
            if (c.email && normalizarTexto(c.email).includes(buscaNorm)) return true;
            return false;
          })
        : clientes;

      // temAnamnese: só se há ficha, sem o conteúdo (quem não vê saúde, como a recepção, também precisa do aviso).
      // acessoSaude: quem pede vê e grava a ficha deste cliente (a tela não oferece edição que a API recusaria)
      // alertasClinicos: alertas em vigor (alertasVigentes: ficha às cegas soma, só a da equipe substitui), só para quem
      // vê a saúde do cliente; a existência da ficha conta no temAnamnese para todos, como a ficha antiga
      const meus = supervisor ? null : await clientesComAcessoSaude(req);
      const comSaude = filtrados.map((c) => c.id);
      // shortcut: só as 20 fichas mais novas de cada cliente entram na conta (leitura limitada, mesmo com muitas fichas
      // às cegas); alerta de ficha às cegas mais antiga que isso some até a equipe registrar uma ficha nova
      const fichas = comSaude.length ? await prisma.$queryRaw<{ clienteId: string; canal: string; alertas: string[] }[]>`
        SELECT "clienteId", canal, alertas FROM (
          SELECT id, "clienteId", canal, alertas, "preenchidoEm",
                 row_number() OVER (PARTITION BY "clienteId" ORDER BY "preenchidoEm" DESC, id DESC) AS n
          FROM "FichaPreenchida" WHERE "vinculadaAoCliente" AND "clienteId" = ANY(${comSaude}::text[])
        ) f WHERE n <= 20 ORDER BY "clienteId", "preenchidoEm" DESC, id DESC` : [];
      const porCliente = new Map<string, { canal: string; alertas: string[] }[]>();
      for (const f of fichas) porCliente.set(f.clienteId, [...(porCliente.get(f.clienteId) ?? []), f]);
      const alertas = new Map([...porCliente].map(([id, lista]) => [id, alertasVigentes(lista)]));
      const comAviso = <T extends { id: string; observacao: string | null }>(c: T, original: { observacao: string | null }, acessoSaude: boolean) =>
        ({ ...c, temAnamnese: temFichaAnamnese(original.observacao) || alertas.has(c.id), acessoSaude, alertasClinicos: acessoSaude ? alertas.get(c.id) ?? [] : [] });
      const lista = filtrados.map((c) => (meus ? comAviso(prepararCliente(c, req, meus.has(c.id)), c, meus.has(c.id)) : comAviso(c, c, true)));
      await registrarListaComSaude(req, 'lista:clientes', lista.filter((c) => c.observacao || c.alertasClinicos.length > 0).map((c) => c.id));
      res.json(lista);
    } catch (error) {
      responderErro(res, error, 'Erro ao buscar clientes');
    }
  });

  // Grava clientes já validados, todos ou nenhum. Pega as travas de nome e de CPF antes de reler a base (outro
  // cadastro pode ter entrado depois da validação), em ordem fixa para dois envios simultâneos não se cruzarem
  const gravarClientes = (
    lista: Array<DadosCliente & { naoReceberWhatsapp?: boolean; dataNascimento?: Date | null }>, observacao: string | null = null,
    depois?: (tx: Prisma.TransactionClient, criados: Array<{ id: string; codigo: number | null }>) => Promise<void>,
  ) => transacaoComTravas(async (tx) => {
    for (const nome of [...new Set(lista.map((d) => normalizarNome(d.nome)))].sort()) await travarNomeCliente(tx, nome);
    for (const cpf of [...new Set(lista.flatMap((d) => (d.cpf ? [d.cpf] : [])))].sort()) await travarChave(tx, `cliente-cpf:${cpf}`);
    const existentes = await tx.cliente.findMany({ where: { removidoEm: null }, select: { nome: true, cpf: true, codigo: true } });
    // O nascimento já chega convertido em Date (lerDataNascimento): aqui só se confere nome e CPF repetidos
    const { erros } = validarImportacao(lista.map((c) => ({ ...c, dataNascimento: undefined })), existentes);
    if (erros.length) throw new HttpError(409, erros[0].mensagem);
    const criados = await tx.cliente.createManyAndReturn({ data: lista.map((d) => ({ ...d, observacao })) });
    if (depois) await depois(tx, criados);
    return criados;
  });

  // Cadastro manual: supervisão, admin e recepção (colaborador não cadastra direto na base)
  router.post('/clientes', verificarToken, async (req, res) => {
    try {
      if (!usuarioGerenciaAgenda(req)) {
        return res.status(403).json({ erro: 'Apenas recepção ou supervisão podem cadastrar clientes.' });
      }
      const { dados, erros } = lerCliente(req.body ?? {});
      if (erros.length) return res.status(400).json({ erro: erros[0].mensagem, erros });
      const dataNascimento = lerDataNascimento(req.body?.dataNascimento);
      if ('erro' in dataNascimento) return res.status(400).json({ erro: dataNascimento.erro });
      const observacao = typeof req.body?.observacao === 'string' ? req.body.observacao.slice(0, LIMITE_OBSERVACAO) : '';
      if (forjaFichaDoTotem(observacao, null)) return res.status(400).json({ erro: MENSAGEM_FICHA_TOTEM_RESERVADA });
      const exigir = (await getEmpresaConfig()).exigirAnamnese && !temFichaAnamnese(observacao);
      // Ficha do formulário configurável na mesma transação: sem ela (quando exigida), o cliente não é criado
      const [criado] = await gravarClientes([{ ...dados, naoReceberWhatsapp: req.body?.naoReceberWhatsapp === true, dataNascimento: dataNascimento.valor ?? null }], observacao || null, async (tx, [novo]) => {
        if ((await gravarFichaNoAto(tx, req, novo, req.body?.respostasFicha)) === 'sem_ficha' && exigir) {
          throw new HttpError(400, MENSAGEM_ANAMNESE_OBRIGATORIA, CODIGO_ANAMNESE_OBRIGATORIA);
        }
      });
      notificar();
      res.status(201).json(usuarioEhSupervisor(req) ? criado : prepararCliente(criado, req, false));
    } catch (error) {
      responderErro(res, error, 'Erro ao criar cliente');
    }
  });

  /**
   * Importação por planilha: o navegador lê o arquivo e manda as linhas ({ nome, telefone, cpf, email }).
   * confirmar=false só valida e devolve a prévia; confirmar=true grava tudo numa transação, e só se não houver
   * nenhum erro (com erro, nada é gravado e a resposta traz a prévia).
   */
  router.post('/clientes/importar', verificarSupervisorToken, async (req, res) => {
    try {
      const linhas: unknown = req.body?.linhas;
      if (!Array.isArray(linhas) || linhas.length === 0) return res.status(400).json({ erro: 'A planilha não tem linhas de clientes.' });
      if (linhas.length > MAX_LINHAS_IMPORTACAO) return res.status(400).json({ erro: `Máximo de ${MAX_LINHAS_IMPORTACAO} clientes por planilha. Divida o arquivo.` });
      if (!linhas.every((l) => l && typeof l === 'object' && !Array.isArray(l))) return res.status(400).json({ erro: 'Formato de linhas inválido.' });

      const existentes = await prisma.cliente.findMany({ where: { removidoEm: null }, select: { nome: true, cpf: true, codigo: true } });
      const { validos, erros, ignoradas } = validarImportacao(linhas as Record<string, unknown>[], existentes);
      const previa = { total: linhas.length, validos: validos.length, erros, ignoradas };
      if (req.body?.confirmar !== true) return res.json(previa);
      if (erros.length) return res.status(422).json({ erro: 'A planilha tem erros. Corrija e envie de novo; nada foi gravado.', ...previa });

      const criados = await gravarClientes(validos);
      notificar();
      res.status(201).json({ ...previa, importados: criados.length });
    } catch (error) {
      responderErro(res, error, 'Erro ao importar clientes');
    }
  });

  router.put('/clientes/:id', verificarToken, async (req, res) => {
    try {
      const { id } = req.params;
      const cliente = await prisma.cliente.findUnique({ where: { id } });
      if (!cliente || cliente.removidoEm) return res.status(404).json({ erro: 'Cliente não encontrado.' });

      const { nome, telefone, cpf, email, observacao } = req.body ?? {};
      const dados: Prisma.ClienteUpdateInput = {};
      const supervisor = usuarioEhSupervisor(req);
      const gerencia = usuarioGerenciaAgenda(req);
      const acessoSaude = supervisor ? new Set<string>([id]) : await clientesComAcessoSaude(req);
      const veSaude = supervisor || acessoSaude.has(id);

      // Colaborador sem acesso de saúde ao cliente não pode atualizar nem consultar este endpoint
      if (!gerencia && !veSaude) {
        return res.status(403).json({ erro: 'Você só pode registrar anamnese de clientes que atende.' });
      }

      let gravouAnamneseRecepcao = false;
      if (observacao !== undefined) {
        if (observacao !== null && typeof observacao !== 'string') return res.status(400).json({ erro: 'Observação inválida.' });
        if (veSaude) {
          dados.observacao = observacao ? observacao.slice(0, LIMITE_OBSERVACAO) : null;
          if (forjaFichaDoTotem(dados.observacao, cliente.observacao)) return res.status(400).json({ erro: MENSAGEM_FICHA_TOTEM_RESERVADA });
          // Com a ficha obrigatória, editar não pode tirar a ficha de quem já tem (seria furar a regra pelo cadastro)
          if (temFichaAnamnese(cliente.observacao) && !temFichaAnamnese(dados.observacao) && (await getEmpresaConfig()).exigirAnamnese) {
            return res.status(400).json({ erro: 'A empresa exige ficha de anamnese: a ficha deste cliente não pode ser apagada.', code: CODIGO_ANAMNESE_OBRIGATORIA });
          }
        } else if (gerencia) {
          // Recepção no balcão: pode preencher ou atualizar o bloco __ANAMNESE_JSON__ sem ver nem apagar a nota médica/totem
          if (observacao) {
            if (observacao.length > LIMITE_OBSERVACAO) return res.status(400).json({ erro: 'A ficha de anamnese ficou grande demais. Resuma as observações.' });
            if (forjaFichaDoTotem(observacao, cliente.observacao)) return res.status(400).json({ erro: MENSAGEM_FICHA_TOTEM_RESERVADA });
            const combinada = atualizarSomenteFichaJson(cliente.observacao, observacao);
            if (!combinada) return res.status(400).json({ erro: 'Preencha ao menos um campo da ficha de anamnese.' });
            if (combinada.length > LIMITE_OBSERVACAO) return res.status(400).json({ erro: 'A ficha de anamnese ficou grande demais. Resuma as observações.' });
            dados.observacao = combinada;
            gravouAnamneseRecepcao = true;
          } else if (telefone === undefined && nome === undefined) {
            return res.status(400).json({ erro: 'Preencha ao menos um campo da ficha de anamnese.' });
          }
        }
      }

      // Dados cadastrais: nome, CPF e e-mail apenas supervisores; telefone também pode ser atualizado pela recepção.
      // Valores mascarados ou nome idêntico ao já gravado não contam como alteração restrita.
      const mudaNome = nome !== undefined && normalizarNome(limparTexto(String(nome))) !== normalizarNome(cliente.nome);
      const mudaCpf = cpf !== undefined && !valorMascarado(cpf);
      const mudaEmail = email !== undefined && email !== null && String(email).trim() !== '';
      const mudaTelefone = telefone !== undefined && !valorMascarado(telefone)
        && (normalizarTelefone(telefone) || null) !== (cliente.telefone || null);

      if ((mudaNome || mudaCpf || mudaEmail || (!gerencia && nome !== undefined)) && !supervisor) {
        return res.status(403).json({ erro: 'Apenas supervisores podem alterar nome, CPF ou e-mail do cliente.' });
      }
      if (mudaTelefone && !gerencia) {
        return res.status(403).json({ erro: 'Apenas a recepção ou supervisores podem alterar o telefone do cliente.' });
      }
      if (supervisor && nome !== undefined) {
        const nomeLimpo = limparTexto(nome);
        if (nomeLimpo.length < 2) return res.status(400).json({ erro: 'O nome do cliente não pode ficar vazio.' });
        // Mesma regra do cadastro (sem HTML, fórmula ou números) quando o nome muda; o atual pode ter o sufixo do totem
        const erroNome = normalizarNome(nomeLimpo) !== normalizarNome(cliente.nome) ? erroNomeCliente(nomeLimpo) : null;
        if (erroNome) return res.status(400).json({ erro: erroNome });
        dados.nome = nomeLimpo.slice(0, 120);
      }
      // LGPD: o pedido de não receber lembretes vale assim que a recepção ou a supervisão registra
      if (gerencia && typeof req.body?.naoReceberWhatsapp === 'boolean') dados.naoReceberWhatsapp = req.body.naoReceberWhatsapp;
      // Aniversário: recepção e supervisão (mesmo nível do telefone)
      if (gerencia) {
        const nascimento = lerDataNascimento(req.body?.dataNascimento);
        if ('erro' in nascimento) return res.status(400).json({ erro: nascimento.erro });
        if (nascimento.valor !== undefined) dados.dataNascimento = nascimento.valor;
      }
      if (gerencia && telefone !== undefined && !valorMascarado(telefone)) {
        if (telefone && !telefoneValido(telefone)) return res.status(400).json({ erro: MENSAGEM_TELEFONE_INVALIDO });
        dados.telefone = normalizarTelefone(telefone) || null;
      }
      if (supervisor && cpf !== undefined && !valorMascarado(cpf)) {
        if (cpf && !cpfValido(cpf)) return res.status(400).json({ erro: MENSAGEM_CPF_INVALIDO });
        dados.cpf = apenasDigitos(cpf) || null;
      }
      if (supervisor && email !== undefined && email !== null) {
        const limpo = limparTexto(email).toLowerCase();
        if (limpo && !emailValido(limpo)) return res.status(400).json({ erro: MENSAGEM_EMAIL_INVALIDO });
        dados.email = limpo || null;
      }

      const atualizado = await transacaoComTravas(async (tx) => {
        // Mesmas travas e ordem da exclusão (nome, depois cliente:id): uma ficha excluída neste instante não volta a
        // receber nome, telefone, CPF ou anamnese
        if (dados.nome) await travarNomeCliente(tx, dados.nome as string);
        await travarChave(tx, `cliente:${id}`);
        const atual = await tx.cliente.findUnique({ where: { id }, select: { removidoEm: true, observacao: true, codigo: true } });
        if (!atual || atual.removidoEm) throw new HttpError(404, 'Cliente não encontrado.');
        // Só quando o nome muda: a tela reenvia o nome em toda edição, e um homônimo antigo travava até trocar o telefone
        if (dados.nome && mudaNome) {
          const homonimo = await clienteComMesmoNome(tx, dados.nome as string, id);
          if (homonimo) throw new HttpError(409, mensagemNomeDuplicado(homonimo, 'carteira'));
        }
        if (gravouAnamneseRecepcao) {
          const recalculada = atualizarSomenteFichaJson(atual.observacao, observacao);
          if (!recalculada || recalculada.length > LIMITE_OBSERVACAO) {
            throw new HttpError(400, 'A ficha de anamnese ficou grande demais. Resuma as observações.');
          }
          dados.observacao = recalculada;
        }
        const gravado = await tx.cliente.update({ where: { id }, data: dados });
        if (gravouAnamneseRecepcao) {
          await registrarAuditoria(req, {
            acao: 'cliente.anamnese',
            alvo: `Cliente #${atual.codigo}`,
            tx,
            antes: { fichaAnamnese: temFichaAnamnese(atual.observacao) },
            depois: { fichaAnamnese: true },
          });
        }
        return gravado;
      });
      notificar();
      res.json(prepararCliente(atualizado, req, veSaude));
    } catch (error) {
      responderErro(res, error, 'Erro ao atualizar cliente');
    }
  });

  // Bloqueio silencioso do agendamento online (só admin e supervisão): o totem recusa o telefone deste cadastro com
  // mensagem neutra. O motivo (opcional) fica só no cadastro, fora da auditoria
  router.patch('/clientes/:id/bloqueio-autoatendimento', verificarSupervisorToken, async (req, res) => {
    try {
      const bloquear = req.body?.bloqueado;
      if (typeof bloquear !== 'boolean') throw new HttpError(400, 'Informe se o cliente fica bloqueado (bloqueado: true ou false).');
      const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 200) || null : null;
      const atualizado = await transacaoComTravas(async (tx) => {
        await travarChave(tx, `cliente:${req.params.id}`);
        const atual = await tx.cliente.findFirst({ where: { id: req.params.id, removidoEm: null }, select: { id: true, codigo: true, bloqueadoAutoatendimento: true } });
        if (!atual) throw new HttpError(404, 'Cliente não encontrado.');
        const gravado = await tx.cliente.update({
          where: { id: atual.id },
          data: { bloqueadoAutoatendimento: bloquear, bloqueadoMotivo: bloquear ? motivo : null, bloqueadoEm: bloquear ? new Date() : null },
        });
        await registrarAuditoria(req, {
          acao: bloquear ? 'cliente.bloqueio_online' : 'cliente.desbloqueio_online',
          alvo: `Cliente #${atual.codigo}`,
          antes: { bloqueadoAutoatendimento: atual.bloqueadoAutoatendimento },
          depois: { bloqueadoAutoatendimento: bloquear },
          tx,
        });
        return gravado;
      });
      notificar();
      res.json(atualizado);
    } catch (error) {
      responderErro(res, error, 'Erro ao alterar o bloqueio do agendamento online');
    }
  });

  // Exclui o cliente (apenas supervisores). Atendimentos marcados impedem a exclusão. Com histórico, os dados
  // pessoais e de saúde são apagados e os atendimentos ficam (financeiro e comissões); sem histórico, apaga tudo.
  router.delete('/clientes/:id', verificarSupervisorToken, async (req, res) => {
    try {
      const { id } = req.params;
      const resultado = await transacaoComTravas(async (tx) => {
        const antes = await tx.cliente.findUnique({ where: { id }, select: { nome: true } });
        if (!antes) return { tipo: 'nao_encontrado' as const };
        // As mesmas travas da marcação (nome: totem e cadastro novo; cliente:id: escolhido na busca): quem marca ao
        // mesmo tempo espera e encontra o cadastro excluído, ou a exclusão espera e encontra o atendimento marcado
        await travarNomeCliente(tx, antes.nome);
        await travarChave(tx, `cliente:${id}`);
        const cliente = await tx.cliente.findUnique({ where: { id } });
        if (!cliente || cliente.removidoEm) return { tipo: 'nao_encontrado' as const };

        // Inclui o que está em andamento ou ainda não foi fechado: anonimizar no meio do atendimento apagaria a ficha
        const marcados = await tx.agendamento.findMany({
          where: { clienteId: id, status: 'scheduled' }, orderBy: { data: 'asc' }, take: 5,
          select: { data: true, colaborador: { select: { nome: true } } },
        });
        if (marcados.length > 0) return { tipo: 'com_marcados' as const, marcados };

        // Quem só veio como acompanhante também tem histórico: o cadastro é anonimizado, não apagado
        const historico = await tx.agendamento.count({ where: { OR: [{ clienteId: id }, { acompanhantes: { some: { id } } }] } });
        if (historico === 0) {
          await tx.cliente.delete({ where: { id } });
          return { tipo: 'excluido' as const };
        }
        await tx.agendamento.updateMany({ where: { clienteId: id }, data: { observacoesSaude: null } });
        // Fichas do formulário são dado de saúde: saem junto com a observação
        await tx.fichaPreenchida.deleteMany({ where: { clienteId: id } });
        await tx.cliente.update({
          where: { id },
          data: { nome: NOME_CLIENTE_REMOVIDO, telefone: null, cpf: null, email: null, observacao: null, removidoEm: new Date() },
        });
        return { tipo: 'anonimizado' as const, historico };
      });

      if (resultado.tipo === 'nao_encontrado') return res.status(404).json({ erro: 'Cliente não encontrado. Ele pode já ter sido excluído.' });
      if (resultado.tipo === 'com_marcados') {
        return res.status(409).json({
          erro: `Este cliente ainda tem atendimento(s) em aberto: ${resultado.marcados
            .map((a) => `${formatarDataHora(a.data)} com ${a.colaborador?.nome ?? 'profissional removido'}`).join('; ')}. `
            + 'Conclua, cancele ou marque falta na agenda antes de excluir o cadastro.',
        });
      }
      notificar();
      res.json({
        mensagem: resultado.tipo === 'excluido'
          ? 'Cliente excluído com sucesso.'
          : `Dados pessoais do cliente apagados. O histórico de ${resultado.historico} atendimento(s) foi mantido sem identificação.`,
      });
    } catch (error) {
      responderErro(res, error, 'Erro ao excluir cliente');
    }
  });

  return router;
}
