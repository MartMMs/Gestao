import { useAuth } from '../../../AuthContext';
import { useCompanyConfig, useEscalaOperacional, useMinhaEscala } from '../../../api';

/**
 * A folga do contrato (o sábado do 5x2, o domingo do 6x1) não impede a equipe de marcar, só avisa. Folga lançada no
 * dia o servidor recusa. O profissional só lê a própria escala; no modo solo não há escala para conferir.
 */
export function AvisoFolgaNaEscala({ colaboradorId, data }: { colaboradorId: string; data: string }) {
  const { token, currentUser } = useAuth();
  const modoSolo = useCompanyConfig(token).data?.modoSolo;
  const gerencia = ['admin', 'supervisor', 'receptionist'].includes(currentUser?.role ?? '');
  const mes = data.slice(0, 7);
  const { data: equipe } = useEscalaOperacional(token, mes, { enabled: gerencia && Boolean(mes) });
  const { data: minha } = useMinhaEscala(token, mes, !gerencia && Boolean(mes) && colaboradorId === currentUser?.id);
  const dia = gerencia
    ? equipe?.find((d) => d.colaboradorId === colaboradorId && d.data === data)
    : colaboradorId === currentUser?.id ? minha?.dias.find((d) => d.data === data) : undefined;
  if (modoSolo || !dia || dia.tipo === 'trabalho') return null;
  return (
    <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-on-surface">
      {colaboradorId === currentUser?.id
        ? 'Você está de folga na escala neste dia. Confirme só se for atender.'
        : 'Este profissional está de folga na escala neste dia. Combine antes de confirmar.'}
    </p>
  );
}
