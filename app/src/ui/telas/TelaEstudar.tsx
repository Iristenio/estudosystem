// Tela Estudar: iniciar sessão → cronômetro (pausar/continuar) → finalizar (campos finais) → concluída.
// Ao lado, as sessões de hoje.
import { useEffect, useState } from 'preact/hooks';
import type { Ciclo, CursoExtra, Disciplina, ItemMaterial, Lei, Sessao, TipoMaterial, TipoSessao } from '../../dominio/tipos';
import type { BlocoNoCiclo } from '../../dominio/ciclo';
import { ID_CICLO, TIPOS_SESSAO } from '../../dominio/tipos';
import { andamentoDoCiclo, blocoDaSessao, blocosParaEscolher } from '../../dominio/ciclo';
import { PainelCiclo } from '../componentes/PainelCiclo';
import { CronometroOutro, FinalizarOutro, NovaOutra } from './EstudarOutros';
import { OndeTempoLateral } from '../componentes/OndeTempoLateral';
import { ordenarDisciplinas } from '../../dominio/disciplinas';
import { lerNumero } from '../../dominio/numeros';
import { artigosLidosDaLei } from '../../dominio/artigos';
import { cursosFora, itensDaDisciplina, listaDaSessao, paginasAnteriores, paginasSugeridas, resumoDoTipo, rotuloItem, tipoMaterialDaSessao, validarParadas } from '../../dominio/material';
import { CamposPaginaParada, lerParadas, type TextosParada } from '../componentes/CamposPaginaParada';
import { itensDaJanela, JanelaMaterial } from '../componentes/JanelaMaterial';
import {
  concluidasDoDia,
  duracaoSegundos,
  erros as calcularErros,
  formatarDuracao,
  formatarDuracaoCurta,
  leisDisponiveis,
  percentualAcerto,
  resumoProducao,
  ROTULO_TIPO,
  sessaoAberta,
  validarDadosFinais,
  validarInicio,
} from '../../dominio/sessoes';
import { useAgora, useEntidade } from '../../dados/ganchos';
import * as acoes from '../acoes/sessoes';
import { useEstado } from '../estado';
import { irPara } from '../rotas';
import { IconeCronometro, IconeGrade, IconeLapis, IconeMais } from '../icones';
import { CampoArtigos } from '../componentes/CampoArtigos';
import { EscolhaMaterial } from '../componentes/EscolhaMaterial';

const fmtHora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtDataLonga = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

export function TelaEstudar() {
  const sessoes = useEntidade('sessoes');
  const disciplinas = useEntidade('disciplinas');
  const leis = useEntidade('leis');
  const ciclo = useEntidade('ciclo').find((c) => c.id === ID_CICLO) ?? null;
  const aberta = sessaoAberta(sessoes);
  // Outros estudos (R45): o mesmo cronômetro; uma sessão aberta por vez, de um tipo ou de outro
  const outras = useEntidade('outras_sessoes');
  const cursos = useEntidade('cursos');
  const outra = aberta ? null : sessaoAberta(outras);

  return (
    <>
      <header class="cabecalho">
        <h1>Estudar</h1>
        <span class="sub">{fmtDataLonga.format(new Date())}</span>
      </header>
      <div class="conteudo">
        <div class="grade-estudar">
          {!aberta && !outra && <NovaSessao disciplinas={disciplinas} leis={leis} sessoes={sessoes} ciclo={ciclo} cursos={cursos} />}
          {outra && outra.situacao !== 'finalizando' && <CronometroOutro s={outra} cursos={cursos} />}
          {outra && outra.situacao === 'finalizando' && <FinalizarOutro s={outra} cursos={cursos} />}
          {aberta && aberta.situacao !== 'finalizando' && <Cronometro s={aberta} disciplinas={disciplinas} leis={leis} sessoes={sessoes} ciclo={ciclo} />}
          {aberta && aberta.situacao === 'finalizando' && <Finalizar s={aberta} disciplinas={disciplinas} leis={leis} sessoes={sessoes} />}
          <div class="coluna-lateral-estudar">
            <Hoje sessoes={sessoes} disciplinas={disciplinas} />
            <OndeTempoLateral />
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------------- Cabeçalho comum: disciplina, tipo, lei e aula ---------------- */

function Identificacao({ s, disciplinas, leis }: { s: Sessao; disciplinas: Disciplina[]; leis: Lei[] }) {
  const d = disciplinas.find((x) => x.id === s.disciplina_id);
  const lei = s.lei_id ? leis.find((l) => l.id === s.lei_id) : null;
  return (
    <div class="identificacao">
      <span class="faixa-cor" style={{ background: d?.cor ?? 'var(--borda)' }} />
      <div>
        <strong>{d?.nome ?? 'Disciplina removida'}</strong>
        <small>
          {ROTULO_TIPO[s.tipo]}
          {lei && ` · ${lei.nome}`}
          {s.aula ? ` · ${s.aula}` : ' · sem descrição da aula'}
        </small>
      </div>
    </div>
  );
}

/* ---------------- 1. Nova sessão ---------------- */

function NovaSessao({
  disciplinas,
  leis,
  sessoes,
  ciclo,
  cursos,
}: {
  disciplinas: Disciplina[];
  leis: Lei[];
  sessoes: Sessao[];
  ciclo: Ciclo | null;
  cursos: CursoExtra[];
}) {
  const { abrirPainel } = useEstado();
  // R45 — "Concurso | Outros estudos"
  const [modo, setModo] = useState<'concurso' | 'outros'>('concurso');
  const [disciplinaId, setDisciplinaId] = useState('');
  const [escolheu, setEscolheu] = useState(false);
  // R44 — com ciclo, a disciplina é escolhida pela lista dos blocos ainda não cumpridos (o atual já vem marcado)
  const andamento = ciclo && ciclo.sequencia.length ? andamentoDoCiclo(ciclo, sessoes) : null;
  const ativaId = (id: string) => disciplinas.some((d) => d.id === id && d.ativa && d.status !== 'excluido');
  const opcoesBloco = andamento ? blocosParaEscolher(andamento).filter((x) => ativaId(x.bloco.disciplina_id)) : [];
  const [bloco, setBloco] = useState<number | null>(null);
  const blocoEscolhido = andamento && bloco ? (andamento.blocos[bloco - 1] ?? null) : null;
  const sugerido = opcoesBloco[0]?.bloco ?? null;
  useEffect(() => {
    if (escolheu || !sugerido) return;
    setBloco(sugerido.ordem);
    setDisciplinaId(sugerido.disciplina_id);
  }, [sugerido?.ordem, sugerido?.disciplina_id, escolheu]);
  const [tipo, setTipo] = useState<TipoSessao | null>(null);
  const [leiId, setLeiId] = useState<string | null>(null);
  const [aula, setAula] = useState('');
  const [erros, setErros] = useState<string[]>([]);
  const ativas = ordenarDisciplinas(disciplinas).filter((d) => d.ativa);
  const opcoesLei = disciplinaId ? leisDisponiveis(leis, disciplinaId) : [];
  // R39 — escolher a aula pela lista do material (PDF/Videoaula)
  const [janela, setJanela] = useState(false);
  const [escolhido, setEscolhido] = useState<{ id: string; rotulo: string } | null>(null);
  const disciplina = disciplinas.find((d) => d.id === disciplinaId);
  const tipoMaterial = tipo ? listaDaSessao(tipo) : null;
  const temLista = (d: Disciplina | undefined, t: TipoSessao | null) => {
    const tm = t ? listaDaSessao(t) : null;
    return !!(d && tm && itensDaJanela(d, tm).length);
  };

  function escolherBloco(ordem: number) {
    const b = andamento?.blocos[ordem - 1];
    if (!b) return;
    setBloco(ordem);
    escolherDisciplina(b.disciplina_id);
  }

  function escolherDisciplina(id: string) {
    setEscolheu(true);
    setDisciplinaId(id);
    setLeiId(null);
    setErros([]);
    setEscolhido(null);
    if (temLista(disciplinas.find((d) => d.id === id), tipo)) setJanela(true);
  }

  function escolherTipo(t: TipoSessao) {
    setTipo(t);
    setErros([]);
    setEscolhido(null);
    if (temLista(disciplina, t)) setJanela(true);
  }

  function escolherDaLista(item: ItemMaterial) {
    const rotulo = rotuloItem(item);
    setAula(rotulo);
    setEscolhido({ id: item.id, rotulo });
    setJanela(false);
  }

  async function iniciar(e: Event) {
    e.preventDefault();
    // Se a aula foi mudada à mão depois de escolher, o item não vem mais marcado
    const materiais_estudados = escolhido && aula === escolhido.rotulo ? [escolhido.id] : [];
    const bloco_ciclo = blocoEscolhido && blocoEscolhido.disciplina_id === disciplinaId ? blocoEscolhido.ordem : null;
    const dados = { disciplina_id: disciplinaId, tipo, aula, lei_id: leiId, materiais_estudados, bloco_ciclo };
    const problemas = validarInicio(dados, disciplinas, leis, sessoes);
    setErros(problemas);
    if (problemas.length) return;
    await acoes.iniciar(dados);
  }

  const seletorModo = (
    <div class="segmentado modo-estudo" role="radiogroup" aria-label="O que vai estudar">
      {(['concurso', 'outros'] as const).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={modo === m} onClick={() => setModo(m)}>
          {m === 'concurso' ? 'Concurso' : 'Outros estudos'}
        </button>
      ))}
    </div>
  );

  if (modo === 'outros') {
    return (
      <section class="cartao cartao-sessao formulario">
        <h2>
          <IconeCronometro /> Nova sessão
        </h2>
        {seletorModo}
        <NovaOutra cursos={cursos} algumaAberta={!!sessaoAberta(sessoes)} />
      </section>
    );
  }

  if (!ativas.length) {
    return (
      <section class="cartao cartao-sessao">
        <div class="vazio">
          <IconeCronometro />
          <strong>Nenhuma disciplina ativa</strong>
          Cadastre ou ative uma disciplina para começar.
          <button class="botao primario" onClick={() => irPara('disciplinas')}>
            Ir para Disciplinas
          </button>
        </div>
      </section>
    );
  }

  return (
    <form class="cartao cartao-sessao formulario" onSubmit={iniciar}>
      <h2>
        <IconeCronometro /> Nova sessão
      </h2>
      {seletorModo}

      {andamento && blocoEscolhido && <PainelCiclo andamento={andamento} bloco={blocoEscolhido} disciplinas={disciplinas} />}

      {andamento && opcoesBloco.length > 0 ? (
        <label class="rotulo">
          Disciplina
          <select
            class="campo campo-largo campo-bloco"
            value={bloco ?? ''}
            onChange={(e) => escolherBloco(Number(e.currentTarget.value))}
          >
            {opcoesBloco.some((x) => !x.pulado) && (
              <optgroup label={`Ciclo ${andamento.numero} — na ordem`}>
                {opcoesBloco.filter((x) => !x.pulado).map((x) => opcaoBloco(x.bloco, disciplinas))}
              </optgroup>
            )}
            {opcoesBloco.some((x) => x.pulado) && (
              <optgroup label="Ficaram para trás">
                {opcoesBloco.filter((x) => x.pulado).map((x) => opcaoBloco(x.bloco, disciplinas))}
              </optgroup>
            )}
          </select>
        </label>
      ) : (
        <fieldset>
          <legend>Disciplina</legend>
          <div class="chips">
            {ativas.map((d) => (
              <button key={d.id} type="button" class="chip" aria-pressed={d.id === disciplinaId} onClick={() => escolherDisciplina(d.id)}>
                <span class="bolinha" style={{ background: d.cor }} />
                {d.nome}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend>Tipo de estudo</legend>
        <div class="segmentado" role="radiogroup">
          {TIPOS_SESSAO.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={t === tipo}
              onClick={() => escolherTipo(t)}
            >
              {ROTULO_TIPO[t]}
            </button>
          ))}
        </div>
      </fieldset>

      {(tipo === 'PDF' || tipo === 'VideoAula') && disciplinaId && (
        <AtalhoMaterial disciplina={disciplinas.find((d) => d.id === disciplinaId)} tipo={tipo === 'PDF' ? 'PDF' : 'Video'} aoAbrir={(p) => abrirPainel(p)} />
      )}

      {tipo === 'Lei Seca' && (
        <label class="rotulo">
          Lei
          {disciplinaId && opcoesLei.length === 0 ? (
            <p class="dica">Esta disciplina não tem leis ativas. Cadastre em Cadastros → Leis secas.</p>
          ) : (
            <select class="campo campo-largo" value={leiId ?? ''} onChange={(e) => setLeiId(e.currentTarget.value || null)}>
              <option value="">{disciplinaId ? 'Escolha a lei…' : 'Escolha antes a disciplina'}</option>
              {opcoesLei.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
            </select>
          )}
        </label>
      )}

      <div class="rotulo">
        <span class="aula-com-lista">
          <label for="campo-aula">{tipo === 'Pré-Aula' ? 'Aula que vai preparar (opcional)' : 'Aula (opcional)'}</label>
          {temLista(disciplina, tipo) && (
            <button type="button" class="link link-inline" onClick={() => setJanela(true)}>
              <IconeGrade /> Escolher da lista
            </button>
          )}
        </span>
        <input
          id="campo-aula"
          class="campo"
          value={aula}
          placeholder="Ex.: Controle concentrado - ADI"
          onInput={(e) => setAula(e.currentTarget.value)}
        />
      </div>

      {janela && disciplina && tipoMaterial && (
        <JanelaMaterial
          disciplina={disciplina}
          tipo={tipoMaterial}
          concluidas={sessoes.filter((s) => s.status !== 'excluido' && s.situacao === 'concluida' && s.disciplina_id === disciplina.id)}
          aoEscolher={escolherDaLista}
          aoFechar={() => setJanela(false)}
          preparar={tipo === 'Pré-Aula'}
        />
      )}

      {erros.length > 0 && (
        <ul class="erros" role="alert">
          {erros.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}

      <button type="submit" class="botao primario botao-grande">
        ▶ Iniciar
      </button>
    </form>
  );
}

/** "24 · BANCO DE DADOS — faltam 37 min" */
function opcaoBloco(b: BlocoNoCiclo, disciplinas: Disciplina[]) {
  const nome = disciplinas.find((d) => d.id === b.disciplina_id)?.nome ?? 'Disciplina removida';
  const falta = ` — faltam ${formatarDuracaoCurta((b.duracao - b.feito) * 3600)}`;
  return (
    <option key={b.ordem} value={b.ordem}>
      {`${b.ordem} · ${nome}${falta}`}
    </option>
  );
}

/** R35 — atalho para lançar o material da disciplina sem sair da tela Estudar. */
function AtalhoMaterial({
  disciplina,
  tipo,
  aoAbrir,
}: {
  disciplina: Disciplina | undefined;
  tipo: TipoMaterial;
  aoAbrir: (p: { tipo: 'material'; disciplinaId: string; tipoMaterial: TipoMaterial }) => void;
}) {
  if (!disciplina) return null;
  const resumo = resumoDoTipo(itensDaDisciplina(disciplina), cursosFora(disciplina), tipo);
  return (
    <p class="atalho-material">
      <span>{resumo ?? (tipo === 'PDF' ? 'Nenhum PDF lançado' : 'Nenhum vídeo lançado')}</span>
      <button type="button" class="link link-inline" onClick={() => aoAbrir({ tipo: 'material', disciplinaId: disciplina.id, tipoMaterial: tipo })}>
        <IconeMais /> Lançar material
      </button>
    </p>
  );
}

/* ---------------- 2. Cronômetro ---------------- */

function Cronometro({ s, disciplinas, leis, sessoes, ciclo }: { s: Sessao; disciplinas: Disciplina[]; leis: Lei[]; sessoes: Sessao[]; ciclo: Ciclo | null }) {
  const { abrirPainel, perguntar } = useEstado();
  const agora = useAgora(1000);
  const pausada = s.situacao === 'pausada';
  // R44 — a evolução da disciplina e do ciclo enchem ao vivo enquanto a sessão corre
  const andamento = ciclo && ciclo.sequencia.length ? andamentoDoCiclo(ciclo, sessoes) : null;
  const n = blocoDaSessao(s);
  const blocoDaVez = andamento
    ? n && andamento.blocos[n - 1]?.disciplina_id === s.disciplina_id
      ? andamento.blocos[n - 1]
      : andamento.blocos.find((b) => b.disciplina_id === s.disciplina_id && !b.cumprido)
    : undefined;

  async function cancelar() {
    const r = await perguntar(
      'Cancelar esta sessão?',
      [{ valor: 'sim', rotulo: 'Sim, apagar sessão', estilo: 'perigo' }],
      'A sessão será apagada e não contará em nada.',
    );
    if (r) await acoes.cancelar(s);
  }

  return (
    <section class={`cartao cartao-sessao cronometro${pausada ? ' pausada' : ''}`}>
      <Identificacao s={s} disciplinas={disciplinas} leis={leis} />

      <div class="relogio" aria-live="off">
        {formatarDuracao(duracaoSegundos(s, agora))}
      </div>
      <p class="situacao">
        <span class="situacao-ponto" />
        {pausada ? 'Pausada' : 'Em andamento'} · iniciada às {fmtHora.format(new Date(s.inicio))}
        {s.segundos_pausados > 0 && ` · ${formatarDuracaoCurta(s.segundos_pausados)} em pausas`}
      </p>

      <button class="link link-inline" onClick={() => abrirPainel({ tipo: 'horarios', id: s.id })}>
        <IconeLapis /> Corrigir horário de início ou aula
      </button>

      {andamento && blocoDaVez && s.inicio >= andamento.iniciado_em && (
        <PainelCiclo andamento={andamento} bloco={blocoDaVez} disciplinas={disciplinas} aoVivo={duracaoSegundos(s, agora) / 3600} comCartoes={false} />
      )}

      <div class="botoes-cronometro">
        {pausada ? (
          <button class="botao primario botao-grande" onClick={() => acoes.continuar(s)}>
            ▶ Continuar
          </button>
        ) : (
          <button class="botao primario botao-grande" onClick={() => acoes.pausar(s)}>
            ❚❚ Pausar
          </button>
        )}
        <button class="botao botao-grande" onClick={() => acoes.finalizar(s)}>
          ■ Finalizar
        </button>
        <button class="botao perigo" onClick={cancelar}>
          Cancelar
        </button>
      </div>
    </section>
  );
}

/* ---------------- 3. Finalizar (relógio congelado) ---------------- */

function Finalizar({ s, disciplinas, leis, sessoes }: { s: Sessao; disciplinas: Disciplina[]; leis: Lei[]; sessoes: Sessao[] }) {
  const { abrirPainel, perguntar, avisar } = useEstado();
  const [textos, setTextos] = useState({ paginas: '', artigos: '', questoes: '', acertos: '' });
  const [erros, setErros] = useState<string[]>([]);
  // R39 — o item escolhido ao iniciar já vem marcado
  const [estudados, setEstudados] = useState<string[]>(s.materiais_estudados ?? []);
  const lei = s.lei_id ? leis.find((l) => l.id === s.lei_id) : undefined;
  const disciplina = disciplinas.find((d) => d.id === s.disciplina_id);
  const tipoMaterial = tipoMaterialDaSessao(s.tipo);
  const concluidas = sessoes.filter((x) => x.status !== 'excluido' && x.situacao === 'concluida');
  // R40 — PDF na 1ª leitura: "parei na página" e páginas lidas sugeridas pelo avanço
  const [textosParada, setTextosParada] = useState<TextosParada>({});
  const [paginasEditadas, setPaginasEditadas] = useState(false);
  const itensDisciplina = disciplina ? itensDaDisciplina(disciplina) : [];
  const anteriores = paginasAnteriores(itensDisciplina, concluidas.filter((x) => x.disciplina_id === s.disciplina_id));
  const pdfsMarcados = estudados.map((id) => itensDisciplina.find((i) => i.id === id && i.tipo === 'PDF')).filter((i) => !!i);
  const paradasDe = (t: TextosParada) => lerParadas(t).filter((p) => estudados.includes(p.id) && anteriores.has(p.id));
  const paradas = paradasDe(textosParada);
  function mudarParadas(t: TextosParada) {
    setTextosParada(t);
    if (paginasEditadas) return;
    const sugestao = paginasSugeridas(paradasDe(t).filter((p) => Number.isInteger(p.pagina)), anteriores);
    setTextos((atual) => ({ ...atual, paginas: sugestao ? String(sugestao) : '' }));
  }
  const dados = {
    paginas: lerNumero(textos.paginas),
    artigos_lidos: textos.artigos,
    materiais_estudados: estudados,
    paginas_paradas: paradas,
    questoes: lerNumero(textos.questoes),
    acertos: lerNumero(textos.acertos),
  };
  const duracao = duracaoSegundos(s);
  const campo = (chave: keyof typeof textos, rotulo: string) => (
    <label class="rotulo">
      {rotulo}
      <input
        class="campo campo-numero"
        inputMode="numeric"
        placeholder="0"
        value={textos[chave]}
        onInput={(e) => {
          setTextos({ ...textos, [chave]: e.currentTarget.value });
          if (chave === 'paginas') setPaginasEditadas(true);
        }}
      />
    </label>
  );
  const parcial = { questoes: dados.questoes ?? 0, acertos: dados.acertos ?? 0 };

  async function concluir(e: Event) {
    e.preventDefault();
    const problemas = [...validarDadosFinais(s.tipo, dados, lei?.total_artigos ?? null), ...(s.tipo === 'PDF' ? validarParadas(paradas, itensDisciplina) : [])];
    setErros(problemas);
    if (problemas.length) return;
    const r = await acoes.concluir(s, dados);
    const ciclo = !r
      ? ''
      : r.fechou
        ? ` · Ciclo ${r.numero} concluído! Começa o Ciclo ${r.numero + 1}`
        : ` · Ciclo ${r.numero}: ${formatarDuracaoCurta(r.feito * 3600)} de ${formatarDuracaoCurta(r.total * 3600)}`;
    avisar({ texto: `Sessão concluída: ${formatarDuracaoCurta(duracao)}${ciclo}` });
  }

  async function cancelar() {
    const r = await perguntar(
      'Cancelar esta sessão?',
      [{ valor: 'sim', rotulo: 'Sim, apagar sessão', estilo: 'perigo' }],
      'A sessão será apagada e não contará em nada.',
    );
    if (r) await acoes.cancelar(s);
  }

  return (
    <form class="cartao cartao-sessao formulario" onSubmit={concluir}>
      <Identificacao s={s} disciplinas={disciplinas} leis={leis} />

      <div class="resumo-final">
        <div>
          <span>Duração</span>
          <strong>{formatarDuracao(duracao)}</strong>
        </div>
        <div>
          <span>Das</span>
          <strong>
            {fmtHora.format(new Date(s.inicio))} às {fmtHora.format(new Date(s.pausado_desde!))}
          </strong>
        </div>
      </div>
      <button type="button" class="link link-inline" onClick={() => abrirPainel({ tipo: 'horarios', id: s.id })}>
        <IconeLapis /> Corrigir horários ou aula
      </button>

      {tipoMaterial && disciplina && (
        <EscolhaMaterial
          disciplina={disciplina}
          tipo={tipoMaterial}
          escolhidos={estudados}
          aoMudar={setEstudados}
          outrasSessoes={concluidas.filter((x) => x.disciplina_id === disciplina.id)}
        />
      )}
      {s.tipo === 'PDF' && <CamposPaginaParada pdfs={pdfsMarcados} anteriores={anteriores} textos={textosParada} aoMudar={mudarParadas} />}
      {s.tipo === 'PDF' && (
        <div class="linha">
          {campo('paginas', 'Páginas lidas')}
          {paradas.length > 0 && !paginasEditadas && <small class="dica">calculado pela página em que parou — pode corrigir</small>}
        </div>
      )}
      {s.tipo === 'Lei Seca' && (
        <CampoArtigos
          valor={textos.artigos}
          aoMudar={(v) => setTextos({ ...textos, artigos: v })}
          total={lei?.total_artigos ?? null}
          jaLidos={lei ? artigosLidosDaLei(lei, concluidas) : undefined}
        />
      )}
      {s.tipo === 'Questões' && (
        <div class="linha campos-questoes">
          {campo('questoes', 'Questões')}
          {campo('acertos', 'Acertos')}
          <div class="calculado">
            <span>Erros</span>
            <strong>{Math.max(0, calcularErros(parcial))}</strong>
          </div>
          <div class="calculado">
            <span>Acerto</span>
            <strong>{String(percentualAcerto(parcial)).replace('.', ',')}%</strong>
          </div>
        </div>
      )}
      {(s.tipo === 'Revisão' || s.tipo === 'Pré-Aula' || (s.tipo === 'VideoAula' && !disciplina)) && <p class="dica">Nada mais a preencher: é só concluir.</p>}

      {erros.length > 0 && (
        <ul class="erros" role="alert">
          {erros.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}

      <div class="botoes-cronometro">
        <button type="submit" class="botao primario botao-grande">
          ✓ Concluir
        </button>
        <button type="button" class="botao botao-grande" onClick={() => acoes.continuar(s)}>
          Voltar ao cronômetro
        </button>
        <button type="button" class="botao perigo" onClick={cancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/* ---------------- Sessões de hoje ---------------- */

function Hoje({ sessoes, disciplinas }: { sessoes: Sessao[]; disciplinas: Disciplina[] }) {
  const hoje = concluidasDoDia(sessoes);
  const total = hoje.reduce((soma, s) => soma + duracaoSegundos(s), 0);
  return (
    <section class="cartao cartao-hoje">
      <h2>
        Hoje <span class="total-hoje">{formatarDuracao(total)}</span>
      </h2>
      {hoje.length === 0 ? (
        <p class="dica">Nenhuma sessão concluída hoje.</p>
      ) : (
        <ul class="lista-hoje">
          {hoje.map((s) => {
            const d = disciplinas.find((x) => x.id === s.disciplina_id);
            const producao = resumoProducao(s);
            return (
              <li key={s.id}>
                <span class="bolinha" style={{ background: d?.cor ?? 'var(--borda)' }} />
                <span class="lista-hoje-texto">
                  <strong>{d?.nome ?? 'Disciplina removida'}</strong>
                  <small>
                    {fmtHora.format(new Date(s.inicio))} · {ROTULO_TIPO[s.tipo]}
                    {producao && ` · ${producao}`}
                    {s.aula && ` · ${s.aula}`}
                  </small>
                </span>
                <span class="lista-hoje-duracao">{formatarDuracaoCurta(duracaoSegundos(s))}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
