import { useEffect, useRef, useState } from "react";
import type { DocMeta, Requisito } from "./api";

/** Quita el prefijo del tipo ("Política de privacidad — Tienda X" → "Tienda X"). */
const nombreCorto = (n: string) => { const i = n.indexOf(" — "); return i > 0 && i < 60 ? n.slice(i + 3) : n; };

/** Íconos de línea simples (24×24), dibujados para esta app. */
const TRAZOS: Record<string, JSX.Element> = {
  escudo: <><path d="M12 3l7 3v5c0 4.4-2.9 8-7 10-4.1-2-7-5.6-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></>,
  enlace: <><path d="M10 14a4 4 0 0 1 0-5.66l2-2a4 4 0 0 1 5.66 5.66l-1 1" /><path d="M14 10a4 4 0 0 1 0 5.66l-2 2a4 4 0 0 1-5.66-5.66l1-1" /></>,
  casilla: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 12l3 3 5-6" /></>,
  maletin: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" /><path d="M3 13h18" /></>,
  documento: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /><path d="M10 13h6M10 17h6" /></>,
  lapiz: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  destello: <><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" /></>,
  recarga: <><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" /></>,
  descarga: <><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></>,
  inicio: <><path d="M4 11l8-7 8 7" /><path d="M6 9.5V20h12V9.5" /></>,
  play: <><path d="M8 5l11 7-11 7z" /></>,
  "panel-izq": <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" /></>,
  "panel-der": <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M15 4v16" /></>,
  candado: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  nube: <><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.2 4.5 4.5 0 0 0 7 18z" /></>,
};
export function Icono({ nombre, tam = 24 }: { nombre: string; tam?: number }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {TRAZOS[nombre] ?? TRAZOS.documento}
    </svg>
  );
}

/** Identidad visual de cada tipo de documento (color, ícono y descripción). */
export const TIPO_INFO: Record<string, { icono: string; c1: string; c2: string; corto: string; desc: string }> = {
  politica_privacidad: { icono: "escudo", c1: "#2563eb", c2: "#1e40af", corto: "Privacidad", desc: "Lo que tu empresa publica sobre cómo trata los datos de sus clientes." },
  contrato_proveedor: { icono: "enlace", c1: "#0d9488", c2: "#115e59", corto: "Proveedores", desc: "Contratos con quienes tratan datos por cuenta tuya: nube, despacho, software." },
  consentimiento: { icono: "casilla", c1: "#7c3aed", c2: "#5b21b6", corto: "Consentimiento", desc: "Formularios y fichas donde las personas autorizan el uso de sus datos." },
  laboral: { icono: "maletin", c1: "#ea580c", c2: "#9a3412", corto: "Laboral", desc: "Contratos de trabajo y reglamento interno: datos de tus trabajadores." },
};
const INFO_DEFECTO = { icono: "documento", c1: "#64748b", c2: "#334155", corto: "Documento", desc: "" };
export const infoTipo = (t: string) => TIPO_INFO[t] ?? INFO_DEFECTO;

const colorPuntaje = (p: number | null) => (p === null ? "#94a3b8" : p >= 80 ? "#16a34a" : p >= 50 ? "#d97706" : "#dc2626");

function promedio(docs: DocMeta[]) {
  const ps = docs.filter((d) => d.auditado && d.puntaje !== null).map((d) => d.puntaje!);
  return ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : null;
}

/**
 * Contorno de cumplimiento alrededor del ícono (cuadrado de bordes redondeados).
 * pathLength=100 permite dibujar exactamente el porcentaje del perímetro.
 */
function Aro({ valor, tam }: { valor: number | null; tam: number }) {
  const m = 4; // margen para el grosor del trazo
  const lado = tam - 2 * m;
  const rx = lado * 0.3;
  return (
    <svg className="aro" width={tam} height={tam} viewBox={`0 0 ${tam} ${tam}`} aria-hidden>
      <rect x={m} y={m} width={lado} height={lado} rx={rx} className="aro-bg" />
      {valor !== null && valor > 0 && (
        <rect x={m} y={m} width={lado} height={lado} rx={rx} className="aro-fg" stroke={colorPuntaje(valor)}
          pathLength={100} strokeDasharray={`${valor} 100`} />
      )}
    </svg>
  );
}

/** Pantalla de inicio: una burbuja por tipo de documento. */
export function Burbujas(props: {
  tipos: Record<string, string>;
  docs: DocMeta[];
  reqs: Requisito[];
  onElegir: (tipo: string) => void;
  onEjemplos: () => void;
}) {
  const { tipos, docs } = props;
  const [verLey, setVerLey] = useState(false);
  const temas = [...new Set(props.reqs.map((r) => r.tema))];
  const porGravedad = (g: Requisito["gravedad"]) => props.reqs.filter((r) => r.gravedad === g).length;
  return (
    <div className="inicio">
      <div className="inicio-intro">
        <h2>¿Qué documento quieres revisar?</h2>
        <p>Elige un tipo. Te mostramos qué exige la ley y auditamos tus documentos frente a ella.</p>
      </div>
      <div className="burbujas">
        {Object.entries(tipos).map(([k, label], i) => {
          const info = infoTipo(k);
          const deTipo = docs.filter((d) => d.tipo === k);
          const prom = promedio(deTipo);
          return (
            <button key={k} className="burbuja-item" style={{ animationDelay: `${i * -1.3}s` }} onClick={() => props.onElegir(k)}
              aria-label={`${label}: ${deTipo.length} documento${deTipo.length === 1 ? "" : "s"}${prom !== null ? `, cumplimiento promedio ${prom}%` : ""}`}>
              <div className="burbuja-wrap">
                <Aro valor={prom} tam={200} />
                <div className="burbuja" style={{ ["--c1" as string]: info.c1, ["--c2" as string]: info.c2 }}>
                  <span className="b-icono"><Icono nombre={info.icono} tam={64} /></span>
                </div>
                {deTipo.length > 0 && <span className="b-cuenta">{deTipo.length}</span>}
              </div>
              <span className="b-label">{info.corto}</span>
              <span className="b-sub">{prom !== null ? <><b style={{ color: colorPuntaje(prom) }}>{prom}%</b> promedio</> : deTipo.length ? "sin auditar" : "sin documentos"}</span>
            </button>
          );
        })}
      </div>
      {docs.length === 0 ? (
        <button className="b-ejemplos" onClick={props.onEjemplos}>✦ Cargar documentos de ejemplo para probar</button>
      ) : (
        <Metricas docs={docs} />
      )}
      {props.reqs.length > 0 && (
        <button className="ley-general" onClick={() => setVerLey(true)}>
          <span className="lg-ico" aria-hidden><Icono nombre="documento" tam={18} /></span>
          <span className="lg-txt">
            <span className="lg-t">Qué revisamos</span>
            <span className="lg-sub"><b>{props.reqs.length}</b> requisitos de la ley en {Object.keys(tipos).length} tipos de documento · {temas.length} temas</span>
          </span>
          <span className="ml-barra lg-barra" aria-hidden title={`${porGravedad("alta")} graves · ${porGravedad("media")} medias · ${porGravedad("baja")} leves`}>
            {(["alta", "media", "baja"] as const).map((g) => porGravedad(g) > 0 && <i key={g} className={`mlb-${g}`} style={{ flex: porGravedad(g) }} />)}
          </span>
          <span className="lg-cta">Ver <span aria-hidden>→</span></span>
        </button>
      )}
      {verLey && <QueRevisamos label="Todos los documentos" reqs={props.reqs} temas={temas} tipos={tipos} onCerrar={() => setVerLey(false)} />}
    </div>
  );
}

/** Portada de un tipo: qué revisa la ley, subir documentos y la lista de documentos de ese tipo. */
export function PortadaTipo(props: {
  tipo: string;
  label: string;
  docs: DocMeta[];
  reqs: Requisito[];
  onVolver: () => void;
  onAbrir: (id: string) => void;
  onSubir: (f: File) => void;
  onEliminar: (d: DocMeta) => void;
  onEjemplos: () => void;
}) {
  const info = infoTipo(props.tipo);
  const fileRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const prom = promedio(props.docs);
  const temas = [...new Set(props.reqs.map((r) => r.tema))];
  const [verLey, setVerLey] = useState(false);
  const porGravedad = (g: Requisito["gravedad"]) => props.reqs.filter((r) => r.gravedad === g).length;

  return (
    <div className="portada" style={{ ["--c1" as string]: info.c1, ["--c2" as string]: info.c2 }}>
      <button className="volver" onClick={props.onVolver}>← Todos los tipos</button>

      <section className="portada-hero">
        <div className="burbuja-wrap chica">
          <Aro valor={prom} tam={124} />
          <div className="burbuja"><span className="b-icono"><Icono nombre={info.icono} tam={64} /></span></div>
        </div>
        <div className="ph-txt">
          <h2>{props.label}</h2>
          <p>{info.desc}</p>
          <div className="ph-stats">
            <span><b>{props.docs.length}</b> documento{props.docs.length === 1 ? "" : "s"}</span>
            <span><b>{props.reqs.length}</b> requisitos de la ley</span>
            {prom !== null && <span><b style={{ color: colorPuntaje(prom) }}>{prom}%</b> cumplimiento promedio</span>}
          </div>
        </div>
      </section>

      <div className="portada-cuerpo">
        <section>
          <h3>Tus documentos</h3>
          <div className="tiles">
            <div
              className={"tile tile-subir" + (drag ? " drag" : "")}
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) props.onSubir(f); }}
            >
              <span className="ts-mas">+</span>
              <b>Subir documento</b>
              <small>Arrástralo aquí o haz clic · TXT, MD, DOCX</small>
              <input ref={fileRef} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => e.target.files?.[0] && props.onSubir(e.target.files[0])} />
            </div>
            {props.docs.map((d) => (
              <div key={d.id} className="tile" role="button" tabIndex={0} onClick={() => props.onAbrir(d.id)}
                onKeyDown={(e) => e.key === "Enter" && props.onAbrir(d.id)}>
                <div className="tile-top">
                  <span className="tile-fmt">{d.formato.toUpperCase()}</span>
                  <button className="x" title="Eliminar" onClick={(e) => { e.stopPropagation(); props.onEliminar(d); }}>×</button>
                </div>
                <b className="tile-nombre" title={d.nombre}>{nombreCorto(d.nombre)}</b>
                <div className="tile-pie">
                  <small>{d.palabras} palabras</small>
                  {d.auditado ? (
                    <span className="pill" style={{ background: colorPuntaje(d.puntaje) }}>{d.puntaje ?? "—"}%</span>
                  ) : (
                    <span className="pill gris">sin auditar</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          {props.docs.length === 0 && (
            <p className="portada-vacia">Aún no tienes documentos de este tipo. <button className="link" onClick={props.onEjemplos}>Cargar ejemplos</button></p>
          )}
        </section>

        {/* Módulo compacto: el detalle se abre al apretarlo */}
        <button className="modulo-ley" onClick={() => setVerLey(true)}>
          <span className="ml-t">Qué revisamos</span>
          <span className="ml-num"><b>{props.reqs.length}</b> requisitos <em>en {temas.length} temas</em></span>
          <span className="ml-barra" aria-hidden>
            {(["alta", "media", "baja"] as const).map((g) => porGravedad(g) > 0 && <i key={g} className={`mlb-${g}`} style={{ flex: porGravedad(g) }} />)}
          </span>
          <span className="ml-leyenda">
            {(["alta", "media", "baja"] as const).map((g) => porGravedad(g) > 0 && (
              <span key={g}><i className={`g-dot g-${g}`} />{porGravedad(g)} {g === "alta" ? "graves" : g === "media" ? "medias" : "leves"}</span>
            ))}
          </span>
          <span className="ml-cta">Ver qué exige la ley <span aria-hidden>→</span></span>
        </button>
      </div>
      {verLey && <QueRevisamos label={props.label} reqs={props.reqs} temas={temas} onCerrar={() => setVerLey(false)} />}
    </div>
  );
}

/** Vista centrada: temas como pestañas y requisitos que se despliegan al hacer clic. */
function QueRevisamos({ label, reqs: todos, temas: temasTodos, tipos, onCerrar }: { label: string; reqs: Requisito[]; temas: string[]; tipos?: Record<string, string>; onCerrar: () => void }) {
  // Vista general: primero se elige el tipo de documento; luego sus temas y requisitos.
  const [tipo, setTipo] = useState<string | null>(tipos ? Object.keys(tipos)[0] : null);
  const reqs = tipo ? todos.filter((r) => r.tipos.includes(tipo)) : todos;
  const temas = tipo ? temasTodos.filter((t) => reqs.some((r) => r.tema === t)) : temasTodos;
  const [tema, setTema] = useState(temas[0]);
  const temaActual = temas.includes(tema) ? tema : temas[0];
  function elegirTipo(t: string) {
    setTipo(t);
    setTema(temasTodos.find((tm) => todos.some((r) => r.tipos.includes(t) && r.tema === tm)) ?? temasTodos[0]);
    setAbierto(null);
  }
  const [abierto, setAbierto] = useState<string | null>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  useEffect(() => { cerrarRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cerrar.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const delTema = reqs.filter((r) => r.tema === temaActual);
  const estilo = tipo ? ({ "--c1": infoTipo(tipo).c1, "--c2": infoTipo(tipo).c2 } as Record<string, string>) : undefined;

  return (
    <div className="detalle-fondo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="detalle qr" role="dialog" aria-modal="true" aria-labelledby="qr-titulo" style={estilo}>
        <header className="det-head">
          <div className="det-titulos">
            <span className="det-estado qr-sub">Qué revisamos</span>
            <h2 id="qr-titulo">{label}</h2>
            <p className="qr-intro">
              {tipos
                ? <>{todos.length} requisitos de la Ley 19.628 modificada por la Ley 21.719, separados por tipo de documento. Elige un tipo, un tema y abre un requisito para ver qué exige.</>
                : <>{reqs.length} requisitos de la Ley 19.628 modificada por la Ley 21.719, agrupados en {temas.length} temas. Elige un tema y abre un requisito para ver qué exige.</>}
            </p>
          </div>
          <div className="det-nav">
            <button ref={cerrarRef} className="ghost det-cerrar" onClick={onCerrar} title="Cerrar (Esc)" aria-label="Cerrar">×</button>
          </div>
        </header>
        {tipos && (
          <nav className="qr-tipos" role="tablist" aria-label="Tipos de documento">
            {Object.entries(tipos).map(([k, etiqueta]) => {
              const info = infoTipo(k);
              const n = todos.filter((r) => r.tipos.includes(k)).length;
              return (
                <button key={k} role="tab" aria-selected={k === tipo} className={k === tipo ? "on" : ""} title={etiqueta}
                  style={{ ["--c1" as string]: info.c1, ["--c2" as string]: info.c2 }} onClick={() => elegirTipo(k)}>
                  <span className="qt-ico"><Icono nombre={info.icono} tam={16} /></span>
                  <span className="qt-txt"><b>{info.corto}</b><small>{n} requisitos</small></span>
                </button>
              );
            })}
          </nav>
        )}
        <div className="qr-cuerpo">
          <nav className="qr-temas" role="tablist" aria-label="Temas">
            {temas.map((t) => {
              const n = reqs.filter((r) => r.tema === t);
              const graves = n.filter((r) => r.gravedad === "alta").length;
              return (
                <button key={t} role="tab" aria-selected={t === temaActual} className={t === temaActual ? "on" : ""} onClick={() => { setTema(t); setAbierto(null); }}>
                  <span>{t}</span>
                  <small>{n.length}{graves ? <i className="g-dot g-alta" title={`${graves} de gravedad alta`} /> : null}</small>
                </button>
              );
            })}
          </nav>
          <ul className="qr-lista" role="tabpanel">
            {delTema.map((r) => (
              <li key={r.id} className={abierto === r.id ? "abierto" : ""}>
                <button className="qr-req" aria-expanded={abierto === r.id} onClick={() => setAbierto(abierto === r.id ? null : r.id)}>
                  <i className={`g-dot g-${r.gravedad}`} title={`gravedad ${r.gravedad}`} />
                  <span className="qr-req-t">{r.titulo}</span>
                  <span className="qr-art">{r.articulo}</span>
                  <span className="qr-chev" aria-hidden>›</span>
                </button>
                {abierto === r.id && (
                  <div className="qr-det">
                    <h4>Qué exige la ley</h4>
                    <p>{r.obligacion}</p>
                    <h4>Qué buscamos en tu documento</h4>
                    <p>{r.que_buscar}</p>
                    <span className={`qr-grav g-${r.gravedad}`}>Gravedad {r.gravedad}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** "hace 5 min", "hace 2 h", "hace 3 días" */
function haceCuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} día${d === 1 ? "" : "s"}`;
}

/** Métricas globales discretas bajo los íconos del inicio. */
function Metricas({ docs }: { docs: DocMeta[] }) {
  const auditados = docs.filter((d) => d.auditado);
  const prom = promedio(docs);
  const noCumple = auditados.reduce((s, d) => s + d.no_cumple, 0);
  const parcial = auditados.reduce((s, d) => s + d.parcial, 0);
  const ultima = auditados.map((d) => d.auditado_en).filter((f): f is string => !!f).sort().at(-1);
  return (
    <dl className="metricas" aria-label="Resumen general">
      <div>
        <dt>Documentos</dt>
        <dd><b>{docs.length}</b><small>{auditados.length} auditado{auditados.length === 1 ? "" : "s"}</small></dd>
      </div>
      <div>
        <dt>Cumplimiento</dt>
        <dd>
          <b style={{ color: colorPuntaje(prom) }}>{prom === null ? "—" : `${prom}%`}</b>
          {prom !== null && <span className="met-barra" aria-hidden><i style={{ width: `${prom}%`, background: colorPuntaje(prom) }} /></span>}
        </dd>
      </div>
      <div>
        <dt>Por corregir</dt>
        <dd>
          <span className="met-punto"><i className="mp-no" />{noCumple}</span>
          <span className="met-punto"><i className="mp-par" />{parcial}</span>
          <small>no cumple · parcial</small>
        </dd>
      </div>
      <div>
        <dt>Última auditoría</dt>
        <dd><b className="met-txt">{ultima ? haceCuanto(ultima) : "—"}</b></dd>
      </div>
    </dl>
  );
}
