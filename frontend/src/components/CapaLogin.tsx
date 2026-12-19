import { PRESETS_LOGIN, ehPresetLogin, type ModoCapaLogin } from '@shared/loginAparencia';
import { urlImagem } from '../features/company/loginAparenciaApi';

type Props = { modo: ModoCapaLogin; capaUrl: string | null; nome: string; className?: string };

// Metade da foto no login (e a prévia no editor): a imagem limpa e o nome da empresa discreto, sem frases de efeito
export function CapaLogin({ modo, capaUrl, nome, className = '' }: Props) {
  const preset = modo === 'preset' && ehPresetLogin(capaUrl) ? PRESETS_LOGIN[capaUrl] : null;
  const foto = modo === 'imagem_custom' ? urlImagem(capaUrl) : null;
  return (
    <div
      className={`relative overflow-hidden flex flex-col justify-end p-8 ${className}`}
      style={{ background: foto ? `center / cover no-repeat url("${foto}"), #1C1917` : preset?.fundo ?? '#F6F5F4', color: foto ? '#FFFFFF' : preset?.texto ?? '#1C1917' }}
      data-capa={modo}
    >
      {foto && <div className="absolute inset-0 bg-linear-to-t from-black/55 via-transparent to-transparent" aria-hidden="true" />}
      <p className="relative text-sm font-medium tracking-tight opacity-90 line-clamp-2 break-words">{nome}</p>
    </div>
  );
}
