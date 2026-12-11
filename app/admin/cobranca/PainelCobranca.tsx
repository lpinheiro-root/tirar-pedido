'use client';

import { Fragment, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/Card';
import { ASSUNTO_PADRAO, EMAIL_COBRANCA, TEXTO_PADRAO, listaEmails, montarHtml, preencher, type TituloCobranca } from '@/lib/cobranca/modelo';
import { enviarCobrancas, salvarEmailCliente, salvarModelo, type ResultadoEnvio } from './actions';

export interface TituloLinha extends TituloCobranca {
  carteira: string;
}

export interface ClienteCobranca {
  cod: string;
  nome: string;
  fantasia: string;
  cnpj: string;
  cidade: string;
  vendedor: string;
  vendedorCod: string;
  emailVendedor: string;
  emailOrgm: string;
  emailSistema: string | null;
  titulos: TituloLinha[];
}

export interface Modelo {
  assunto: string;
  texto: string;
  atualizadoPor: string | null;
  atualizadoEm: string | null;
}

export interface Envio {
  id: number;
  cliente_cod: string;
  cliente: string;
  emails: string;
  qtd: number;
  total: number;
  ok: boolean;
  erro: string | null;
  enviado_por: string | null;
  enviado_em: string;
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const diasDesde = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

export function PainelCobranca({ clientes, envios, modelo }: { clientes: ClienteCobranca[]; envios: Envio[]; modelo: Modelo }) {
  const router = useRouter();
  const [assunto, setAssunto] = useState(modelo.assunto);
  const [texto, setTexto] = useState(modelo.texto);
  const [busca, setBusca] = useState('');
  const [diasMin, setDiasMin] = useState(1);
  const [ocultarRecentes, setOcultarRecentes] = useState(false);
  const [soComEmail, setSoComEmail] = useState(false);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  // títulos desmarcados dentro da setinha (por padrão vão todos os vencidos do filtro)
  const [fora, setFora] = useState<Set<number>>(new Set());
  const [aberto, setAberto] = useState<string | null>(null);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState('');
  const [erroEmail, setErroEmail] = useState<string | null>(null);
  const [janela, setJanela] = useState(false);
  const [verHistorico, setVerHistorico] = useState(false);

  const ultimoEnvio = useMemo(() => {
    const m = new Map<string, Envio>();
    for (const e of envios) if (e.ok && !m.has(e.cliente_cod)) m.set(e.cliente_cod, e);
    return m;
  }, [envios]);

  const emailDe = (c: ClienteCobranca) => emails[c.cod] ?? c.emailSistema ?? c.emailOrgm;
  const titulosDe = (c: ClienteCobranca) => c.titulos.filter((t) => t.dias >= diasMin);
  const enviaveisDe = (c: ClienteCobranca) => titulosDe(c).filter((t) => !fora.has(t.finMovId));

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const soDig = q.replace(/\D/g, '');
    return clientes
      .filter((c) => titulosDe(c).length > 0)
      .filter((c) => !q || `${c.nome} ${c.fantasia} ${c.cod} ${c.cidade} ${c.vendedor} ${c.emailVendedor}`.toLowerCase().includes(q) || (soDig.length >= 4 && c.cnpj.replace(/\D/g, '').includes(soDig)))
      .filter((c) => !soComEmail || listaEmails(emailDe(c)).length > 0)
      .filter((c) => {
        if (!ocultarRecentes) return true;
        const u = ultimoEnvio.get(c.cod);
        return !u || diasDesde(u.enviado_em) >= 7;
      })
      .map((c) => {
        const ts = titulosDe(c);
        return { c, qtd: ts.length, total: ts.reduce((s, t) => s + t.saldo, 0), maior: Math.max(...ts.map((t) => t.dias)) };
      })
      .sort((a, b) => b.total - a.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientes, busca, diasMin, soComEmail, ocultarRecentes, emails, ultimoEnvio]);

  const visiveisComEmail = lista.filter((l) => listaEmails(emailDe(l.c)).length > 0).map((l) => l.c.cod);
  const todosMarcados = visiveisComEmail.length > 0 && visiveisComEmail.every((c) => marcados.has(c));
  const selecionados = lista.filter((l) => marcados.has(l.c.cod));
  const totalSel = selecionados.reduce((s, l) => s + enviaveisDe(l.c).reduce((x, t) => x + t.saldo, 0), 0);

  function alternar(cod: string) {
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(cod)) n.delete(cod);
      else n.add(cod);
      return n;
    });
  }

  function alternarTitulo(id: number) {
    setFora((f) => {
      const n = new Set(f);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function salvarEmail(c: ClienteCobranca) {
    setErroEmail(null);
    const r = await salvarEmailCliente(c.cod, rascunho);
    if (r.erro) return setErroEmail(r.erro);
    setEmails((e) => ({ ...e, [c.cod]: r.emails || c.emailOrgm }));
    setEditando(null);
  }

  const totalGeral = lista.reduce((s, l) => s + l.total, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi rotulo="Clientes com título vencido" valor={String(lista.length)} />
        <Kpi rotulo="Total vencido (filtro)" valor={brl(totalGeral)} />
        <Kpi rotulo="Sem e-mail" valor={String(lista.filter((l) => !listaEmails(emailDe(l.c)).length).length)} />
        <Kpi rotulo="Cobrados nos últimos 7 dias" valor={String(lista.filter((l) => { const u = ultimoEnvio.get(l.c.cod); return u && diasDesde(u.enviado_em) < 7; }).length)} />
      </div>

      <CardModelo
        modelo={modelo}
        assunto={assunto}
        texto={texto}
        setAssunto={setAssunto}
        setTexto={setTexto}
        exemplo={lista[0]?.c ?? null}
        titulosExemplo={lista[0] ? titulosDe(lista[0].c) : []}
      />

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-label text-on-surface-variant">
            Buscar
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente, CNPJ, cidade, vendedor…" className="mt-1 w-72 rounded-md border border-slate-300 px-3 py-1.5 text-body-sm text-on-surface" />
          </label>
          <label className="flex flex-col text-label text-on-surface-variant">
            Atraso mínimo (dias)
            <input type="number" min={1} value={diasMin} onChange={(e) => setDiasMin(Math.max(1, Number(e.target.value) || 1))} className="mt-1 w-28 rounded-md border border-slate-300 px-3 py-1.5 text-body-sm text-on-surface" />
          </label>
          <label className="inline-flex items-center gap-2 pb-1.5 text-body-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={ocultarRecentes} onChange={(e) => setOcultarRecentes(e.target.checked)} />
            Esconder quem já foi cobrado nos últimos 7 dias
          </label>
          <label className="inline-flex items-center gap-2 pb-1.5 text-body-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={soComEmail} onChange={(e) => setSoComEmail(e.target.checked)} />
            Só clientes com e-mail
          </label>
          <div className="ml-auto flex items-center gap-3">
            {marcados.size > 0 && (
              <button type="button" onClick={() => setMarcados(new Set())} className="text-body-sm text-primary underline">
                Desmarcar todos
              </button>
            )}
            <button
              type="button"
              disabled={!selecionados.length}
              onClick={() => setJanela(true)}
              className="rounded-lg bg-primary px-4 py-2 text-body-sm font-semibold text-white disabled:opacity-40"
            >
              Enviar cobrança ({selecionados.length}){selecionados.length ? ` · ${brl(totalSel)}` : ''}
            </button>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="max-h-[calc(100vh-7rem)] overflow-auto">
          <table className="w-full border-collapse text-body-sm">
            <thead>
              <tr className="bg-primary text-white [&>th]:sticky [&>th]:top-0 [&>th]:z-20 [&>th]:bg-primary">
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    title="Marcar todos os clientes da lista que têm e-mail"
                    className="h-4 w-4 accent-white"
                    checked={todosMarcados}
                    onChange={(e) => setMarcados(e.target.checked ? new Set([...Array.from(marcados), ...visiveisComEmail]) : new Set())}
                  />
                </th>
                <th className="px-2 py-2 text-left">Cliente</th>
                <th className="px-2 py-2 text-right">Títulos</th>
                <th className="px-2 py-2 text-right">Maior atraso</th>
                <th className="px-2 py-2 text-right">Total vencido</th>
                <th className="px-2 py-2 text-left">E-mail</th>
                <th className="px-2 py-2 text-left">Última cobrança</th>
              </tr>
            </thead>
            <tbody>
              {lista.map(({ c, qtd, total, maior }) => {
                const email = emailDe(c);
                const temEmail = listaEmails(email).length > 0;
                const u = ultimoEnvio.get(c.cod);
                const abrir = aberto === c.cod;
                const enviaveis = enviaveisDe(c);
                return (
                  <Fragment key={c.cod}>
                    <tr className={`border-b border-slate-100 ${marcados.has(c.cod) ? 'bg-blue-50' : 'hover:bg-slate-50'}`}>
                      <td className="px-3 py-1.5 text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          disabled={!temEmail}
                          title={temEmail ? '' : 'Cadastre um e-mail para poder enviar'}
                          checked={marcados.has(c.cod)}
                          onChange={() => alternar(c.cod)}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <button type="button" onClick={() => setAberto(abrir ? null : c.cod)} className="text-left">
                          <span className="mr-1 inline-block w-3 text-primary">{abrir ? '▾' : '▸'}</span>
                          <span className="font-semibold">{c.fantasia || c.nome}</span>
                          <span className="ml-2 text-label text-on-surface-variant">
                            {c.cod}
                            {c.cidade ? ` · ${c.cidade}` : ''} · {c.vendedor}
                          </span>
                          <span className="block pl-4 text-label text-on-surface-variant">
                            Representante: {c.emailVendedor ? <span className="break-all text-primary">{c.emailVendedor}</span> : <span className="text-amber-700">sem e-mail no ORGM</span>}
                          </span>
                          {c.fantasia && c.fantasia !== c.nome && <span className="block pl-4 text-label text-on-surface-variant">{c.nome}</span>}
                        </button>
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {enviaveis.length !== qtd ? `${enviaveis.length} de ${qtd}` : qtd}
                      </td>
                      <td className={`px-2 py-1.5 text-right ${maior > 60 ? 'font-semibold text-red-700' : maior > 30 ? 'text-amber-700' : ''}`}>{maior} dias</td>
                      <td className="px-2 py-1.5 text-right font-semibold">{brl(total)}</td>
                      <td className="px-2 py-1.5">
                        {editando === c.cod ? (
                          <div className="flex items-center gap-1">
                            <input
                              autoFocus
                              value={rascunho}
                              onChange={(e) => setRascunho(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') salvarEmail(c);
                                if (e.key === 'Escape') setEditando(null);
                              }}
                              placeholder="email@cliente.com; outro@cliente.com"
                              className="w-64 rounded border border-slate-300 px-2 py-1 text-body-sm"
                            />
                            <button type="button" onClick={() => salvarEmail(c)} className="rounded bg-primary px-2 py-1 text-label text-white">
                              Salvar
                            </button>
                            <button type="button" onClick={() => setEditando(null)} className="px-1 text-label text-on-surface-variant">
                              ✕
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditando(c.cod);
                              setRascunho(email);
                              setErroEmail(null);
                            }}
                            title="Clique para trocar o e-mail de cobrança deste cliente"
                            className="text-left"
                          >
                            {temEmail ? <span className="break-all">{email}</span> : <span className="text-red-700">sem e-mail · cadastrar</span>}
                            {(emails[c.cod] ?? c.emailSistema) && <span className="ml-1 rounded bg-blue-100 px-1 text-[11px] text-blue-800">trocado no sistema</span>}
                          </button>
                        )}
                        {editando === c.cod && erroEmail && <p className="text-label text-red-700">{erroEmail}</p>}
                      </td>
                      <td className="px-2 py-1.5 text-label text-on-surface-variant">
                        {u ? (
                          <>
                            {dataHora(u.enviado_em)}
                            <span className="block">por {u.enviado_por ?? '—'}</span>
                          </>
                        ) : (
                          'nunca'
                        )}
                      </td>
                    </tr>
                    {abrir && (
                      <tr className="bg-[#f7f9ff]">
                        <td />
                        <td colSpan={6} className="px-2 pb-3 pt-1">
                          <p className="mb-1 text-label text-on-surface-variant">Desmarque o título que não deve ir no e-mail (ex.: já negociado).</p>
                          <table className="w-full text-[13px]">
                            <thead>
                              <tr className="text-left text-on-surface-variant">
                                <th className="w-8" />
                                <th className="py-1">Documento</th>
                                <th>Empresa</th>
                                <th>Emissão</th>
                                <th>Vencimento</th>
                                <th className="text-right">Dias</th>
                                <th className="text-right">Em aberto</th>
                                <th className="pl-4">Carteira</th>
                              </tr>
                            </thead>
                            <tbody>
                              {titulosDe(c).map((t) => (
                                <tr key={t.finMovId} className={`border-t border-slate-200 ${fora.has(t.finMovId) ? 'text-slate-400 line-through' : ''}`}>
                                  <td>
                                    <input type="checkbox" className="h-4 w-4 accent-primary" checked={!fora.has(t.finMovId)} onChange={() => alternarTitulo(t.finMovId)} />
                                  </td>
                                  <td className="py-1">{t.documento}</td>
                                  <td>{t.empresa}</td>
                                  <td>{br(t.emissao)}</td>
                                  <td>{br(t.vencimento)}</td>
                                  <td className="text-right">{t.dias}</td>
                                  <td className="text-right">{brl(t.saldo)}</td>
                                  <td className="pl-4">{t.carteira}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <HistoricoCliente envios={envios.filter((e) => e.cliente_cod === c.cod)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!lista.length && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-on-surface-variant">
                    Nenhum cliente com título vencido neste filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4">
        <button type="button" onClick={() => setVerHistorico(!verHistorico)} className="text-body-sm font-semibold text-primary">
          {verHistorico ? '▾' : '▸'} Histórico de e-mails enviados ({envios.length})
        </button>
        {verHistorico && (
          <div className="mt-3 max-h-[60vh] overflow-auto">
            <TabelaEnvios envios={envios} comCliente />
          </div>
        )}
      </Card>

      {janela && (
        <JanelaEnvio
          selecionados={selecionados.map((l) => ({ c: l.c, email: emailDe(l.c), titulos: enviaveisDe(l.c) }))}
          assuntoInicial={assunto}
          textoInicial={texto}
          onFechar={(enviou) => {
            setJanela(false);
            if (enviou) {
              setMarcados(new Set());
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}

function CardModelo({
  modelo,
  assunto,
  texto,
  setAssunto,
  setTexto,
  exemplo,
  titulosExemplo,
}: {
  modelo: Modelo;
  assunto: string;
  texto: string;
  setAssunto: (v: string) => void;
  setTexto: (v: string) => void;
  exemplo: ClienteCobranca | null;
  titulosExemplo: TituloCobranca[];
}) {
  const [aberto, setAberto] = useState(true);
  const [verPrevia, setVerPrevia] = useState(false);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvo, setSalvo] = useState({ assunto: modelo.assunto, texto: modelo.texto, por: modelo.atualizadoPor, em: modelo.atualizadoEm });
  const mudou = assunto !== salvo.assunto || texto !== salvo.texto;

  function salvar() {
    setMsg(null);
    startTransition(async () => {
      const r = await salvarModelo(assunto, texto);
      if (r.erro) setMsg({ ok: false, texto: r.erro });
      else {
        setSalvo({ assunto: assunto.trim(), texto: texto.trim(), por: 'você', em: r.em ?? null });
        setMsg({ ok: true, texto: 'Texto salvo. Vale para todos da cobrança.' });
      }
    });
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setAberto(!aberto)} className="text-body font-semibold text-on-surface">
          <span className="mr-1 text-primary">{aberto ? '▾' : '▸'}</span>O que vai escrito no e-mail
        </button>
        <span className="text-label text-on-surface-variant">
          {salvo.em ? `Último ajuste: ${dataHora(salvo.em)}${salvo.por ? ` por ${salvo.por}` : ''}` : 'Texto padrão do sistema'}
        </span>
      </div>
      {aberto && (
        <div className="mt-3 space-y-3">
          <p className="text-body-sm text-on-surface-variant">
            Este é o texto que cada cliente recebe. Onde estiver <code>{'{cliente}'}</code> entra o nome do cliente. A tabela com os títulos
            vencidos (documento, empresa, emissão, vencimento, dias e valor), o total e a assinatura &quot;Departamento de Cobrança&quot; entram
            sozinhos depois do texto. Pode mudar e salvar: fica como padrão para todo mundo da cobrança.
          </p>
          <label className="block text-label text-on-surface-variant">
            Assunto
            <input value={assunto} onChange={(e) => setAssunto(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-body-sm text-on-surface" />
          </label>
          <label className="block text-label text-on-surface-variant">
            Texto
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={9} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-body-sm text-on-surface" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={pending || !mudou} onClick={salvar} className="rounded-lg bg-primary px-4 py-2 text-body-sm font-semibold text-white disabled:opacity-40">
              {pending ? 'Salvando…' : 'Salvar texto'}
            </button>
            {mudou && (
              <button type="button" onClick={() => { setAssunto(salvo.assunto); setTexto(salvo.texto); }} className="text-body-sm text-on-surface-variant underline">
                Desfazer mudanças
              </button>
            )}
            <button type="button" onClick={() => { setAssunto(ASSUNTO_PADRAO); setTexto(TEXTO_PADRAO); }} className="text-body-sm text-on-surface-variant underline">
              Voltar ao texto padrão do sistema
            </button>
            {exemplo && (
              <button type="button" onClick={() => setVerPrevia(!verPrevia)} className="text-body-sm text-primary underline">
                {verPrevia ? 'Esconder prévia' : 'Ver como o cliente recebe'}
              </button>
            )}
            {msg && <span className={`text-body-sm ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.texto}</span>}
          </div>
          {verPrevia && exemplo && (
            <div className="rounded-md border border-slate-200 bg-white p-4">
              <p className="mb-2 text-label text-on-surface-variant">
                Exemplo com o cliente {exemplo.fantasia || exemplo.nome} · <strong>Assunto:</strong> {preencher(assunto, exemplo.nome)}
              </p>
              <div dangerouslySetInnerHTML={{ __html: montarHtml(texto, exemplo.nome, titulosExemplo) }} />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Kpi({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Card className="p-4">
      <p className="text-label text-on-surface-variant">{rotulo}</p>
      <p className="mt-1 text-h3 font-semibold text-on-surface">{valor}</p>
    </Card>
  );
}

function HistoricoCliente({ envios }: { envios: Envio[] }) {
  if (!envios.length) return <p className="mt-2 text-label text-on-surface-variant">Nenhum e-mail de cobrança enviado para este cliente ainda.</p>;
  return (
    <div className="mt-3">
      <p className="mb-1 text-label font-semibold text-on-surface-variant">E-mails já enviados para este cliente</p>
      <TabelaEnvios envios={envios} />
    </div>
  );
}

function TabelaEnvios({ envios, comCliente = false }: { envios: Envio[]; comCliente?: boolean }) {
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="text-left text-on-surface-variant">
          <th className="py-1">Quando</th>
          {comCliente && <th>Cliente</th>}
          <th>Para</th>
          <th className="text-right">Títulos</th>
          <th className="text-right">Valor</th>
          <th className="pl-4">Quem mandou</th>
          <th className="pl-4">Situação</th>
        </tr>
      </thead>
      <tbody>
        {envios.map((e) => (
          <tr key={e.id} className="border-t border-slate-200">
            <td className="py-1">{dataHora(e.enviado_em)}</td>
            {comCliente && <td>{e.cliente}</td>}
            <td className="break-all">{e.emails}</td>
            <td className="text-right">{e.qtd}</td>
            <td className="text-right">{brl(e.total)}</td>
            <td className="pl-4">{e.enviado_por ?? '—'}</td>
            <td className="pl-4">{e.ok ? <span className="text-green-700">✅ enviado</span> : <span className="text-red-700" title={e.erro ?? ''}>❌ falhou</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function JanelaEnvio({
  selecionados,
  assuntoInicial,
  textoInicial,
  onFechar,
}: {
  selecionados: { c: ClienteCobranca; email: string; titulos: TituloLinha[] }[];
  assuntoInicial: string;
  textoInicial: string;
  onFechar: (enviou: boolean) => void;
}) {
  const [assunto, setAssunto] = useState(assuntoInicial);
  const [texto, setTexto] = useState(textoInicial);
  const [pending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [resultados, setResultados] = useState<ResultadoEnvio[] | null>(null);
  const [previa, setPrevia] = useState(0);
  const [copiaRep, setCopiaRep] = useState(false);

  const validos = selecionados.filter((s) => s.titulos.length > 0);
  const semTitulo = selecionados.length - validos.length;
  const p = validos[Math.min(previa, validos.length - 1)];
  const nomeCli = (c: ClienteCobranca) => c.nome;

  function enviar() {
    setErro(null);
    startTransition(async () => {
      const r = await enviarCobrancas(
        validos.map((s) => ({ clienteCod: s.c.cod, cliente: nomeCli(s.c), emails: s.email, finMovIds: s.titulos.map((t) => t.finMovId) })),
        assunto,
        texto,
        copiaRep
      );
      if (r.erro) setErro(r.erro);
      else setResultados(r.resultados ?? []);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4" onClick={() => !pending && onFechar(!!resultados)}>
      <div className="my-6 w-full max-w-4xl rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-h3 font-semibold">Enviar e-mail de cobrança</h2>
        {resultados ? (
          <>
            <p className="mt-2 text-body-sm">
              {resultados.filter((r) => r.ok).length} enviado(s), {resultados.filter((r) => !r.ok).length} com problema. Cópia de cada um foi para {EMAIL_COBRANCA}.
            </p>
            <ul className="mt-3 max-h-[55vh] space-y-1 overflow-auto text-body-sm">
              {resultados.map((r) => (
                <li key={r.clienteCod} className={r.ok ? 'text-green-800' : 'text-red-700'}>
                  {r.ok ? '✅' : '❌'} <strong>{r.cliente}</strong>: {r.mensagem}
                </li>
              ))}
            </ul>
            <div className="mt-4 text-right">
              <button type="button" onClick={() => onFechar(true)} className="rounded-lg bg-primary px-4 py-2 text-body-sm font-semibold text-white">
                Fechar
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 text-body-sm text-on-surface-variant">
              Um e-mail para cada cliente ({validos.length}), com a lista dos títulos vencidos dele. Sai de noreplay@natuhair.ind.br com cópia para{' '}
              <strong>{EMAIL_COBRANCA}</strong>; se o cliente responder, a resposta vai para {EMAIL_COBRANCA}. Use <code>{'{cliente}'}</code> para pôr o nome do cliente.
              {semTitulo > 0 && <span className="block text-amber-800">{semTitulo} cliente(s) marcados ficaram sem nenhum título e não vão receber.</span>}
            </p>
            <label className="mt-3 inline-flex items-center gap-2 text-body-sm text-on-surface">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={copiaRep} onChange={(e) => setCopiaRep(e.target.checked)} />
              Mandar cópia também para o representante de cada cliente (e-mail do cadastro dele no ORGM)
            </label>
            <label className="mt-3 block text-label text-on-surface-variant">
              Assunto
              <input value={assunto} onChange={(e) => setAssunto(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-body-sm text-on-surface" />
            </label>
            <label className="mt-3 block text-label text-on-surface-variant">
              Texto (só para este envio; para mudar o padrão use o quadro &quot;O que vai escrito no e-mail&quot;)
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={8} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-body-sm text-on-surface" />
            </label>

            {p && (
              <div className="mt-4">
                <div className="mb-1 flex items-center gap-2 text-label text-on-surface-variant">
                  <span>Prévia:</span>
                  <select value={previa} onChange={(e) => setPrevia(Number(e.target.value))} className="rounded border border-slate-300 px-2 py-1 text-body-sm">
                    {validos.map((s, i) => (
                      <option key={s.c.cod} value={i}>
                        {s.c.fantasia || s.c.nome}
                      </option>
                    ))}
                  </select>
                  <span className="break-all">
                    para: {listaEmails(p.email).join(', ')} · cópia: {EMAIL_COBRANCA}
                    {copiaRep && (p.c.emailVendedor ? `, ${p.c.emailVendedor} (representante)` : ' · representante sem e-mail')}
                  </span>
                </div>
                <p className="text-body-sm">
                  <strong>Assunto:</strong> {preencher(assunto, nomeCli(p.c))}
                </p>
                <div className="mt-2 max-h-[40vh] overflow-auto rounded-md border border-slate-200 p-4" dangerouslySetInnerHTML={{ __html: montarHtml(texto, nomeCli(p.c), p.titulos) }} />
              </div>
            )}

            {erro && <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-body-sm text-red-800">{erro}</p>}
            <div className="mt-4 flex items-center justify-end gap-3">
              {pending && <span className="text-body-sm text-on-surface-variant">Enviando… (uns 3 segundos por cliente, não feche a página)</span>}
              <button type="button" disabled={pending} onClick={() => onFechar(false)} className="px-3 py-2 text-body-sm text-on-surface-variant">
                Cancelar
              </button>
              <button type="button" disabled={pending || !validos.length} onClick={enviar} className="rounded-lg bg-primary px-4 py-2 text-body-sm font-semibold text-white disabled:opacity-40">
                {pending ? 'Enviando…' : `Enviar ${validos.length} e-mail(s)`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
