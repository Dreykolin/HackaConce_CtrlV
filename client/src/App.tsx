import { useEffect, useMemo, useRef, useState } from "react";
import { api, type DocMeta, type Documento, type Estado, type Health, type Proveedor, type Requisito, type Resultado } from "./api";
import { Visor } from "./Visor";

const ESTADO: Record<Estado, { label: string; orden: number }> = {
  no_cumple: { label: "No cumple", orden: 0 },
  parcial: { label: "Parcial", orden: 1 },
  sin_evaluar: { label: "Sin evaluar", orden: 2 },
  cumple: { label: "Cumple", orden: 3 },
  no_aplica: { label: "No aplica", orden: 4 },
};
const GRAV = { alta: 0, media: 1, baja: 2 } as const;

function colorPuntaje(p: number | null) {
  if (p === null) return "#8a8a85";
  return p >= 80 ? "#2f8f5b" : p >= 50 ? "#d98e04" : "#c93a3a";
}

export default function App() {
  const [tipos, setTipos] = useState<Record<string, string>>({});
  const [reqs, setReqs] = useState<Record<string, Requisito>>({});
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [doc, setDoc] = useState<Documento | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [progreso, setProgreso] = useState<{ hechos: number; total: number } | null>(null);
  const [activo, setActivo] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Estado | "todos">("todos");
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tipoSubida, setTipoSubida] = useState("politica_privacidad");
  const [health, setHealth] = useState<Health | null>(null);
  const [proveedor, setProveedorState] = useState<Proveedor>(() => (localStorage.getItem("proveedor") as Proveedor) || "ollama");
  const setProveedor = (p: Proveedor) => { setProveedorState(p); localStorage.setItem("proveedor", p); };
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController>();

  const refrescar = () => api.listar().then(setDocs);

  useEffect(() => {
    api.tipos().then(setTipos);
    api.requisitos().then((rs) => setReqs(Object.fromEntries(rs.map((r) => [r.id, r]))));
    refrescar();
    api.health().then((h) => {
      setHealth(h);
      if (!localStorage.getItem("proveedor")) setProveedorState(h.defecto);
      if (h.claude.disponible === false && localStorage.getItem("proveedor") === "claude") setProveedorState("ollama");
    }).catch(() => setAviso("No se puede conectar con el backend (puerto 3002)."));
  }, []);

  async function abrir(id: string) {
    abortRef.current?.abort();
    setProgreso(null);
    setError(null);
    setActivo(null);
    setFiltro("todos");
    const d = await api.obtener(id);
    setDoc(d);
    setResultados(d.auditoria?.resultados ?? []);
  }

  async function subir(f: File) {
    setError(null);
    try {
      const d = await api.subir(f, tipoSubida);
      await refrescar();
      abrir(d.id);
    } catch (e: any) {
      setError(e.message);
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  async function eliminar(d: DocMeta) {
    if (!confirm(`¿Eliminar "${d.nombre}"? Se borra del almacenamiento local y no se puede deshacer.`)) return;
    await api.eliminar(d.id);
    if (doc?.id === d.id) { setDoc(null); setResultados([]); }
    refrescar();
  }

  async function auditar() {
    if (!doc) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setResultados([]);
    setError(null);
    setProgreso({ hechos: 0, total: 0 });
    try {
      await api.auditar(doc.id, proveedor, (e) => {
        if (e.tipo === "inicio") setProgreso({ hechos: 0, total: e.total });
        if (e.tipo === "progreso") {
          setProgreso({ hechos: e.hechos, total: e.total });
          setResultados((rs) => [...rs, ...e.resultados]);
        }
        if (e.tipo === "fin") {
          setDoc((d) => (d ? { ...d, auditoria: e.auditoria } : d));
          setResultados(e.auditoria.resultados);
        }
        if (e.tipo === "error") setError(e.mensaje);
      }, ac.signal);
      refrescar();
    } catch (e: any) {
      if (!ac.signal.aborted) setError(e.message);
    }
    if (!ac.signal.aborted) setProgreso(null);
  }

  function irA(rid: string) {
    setActivo(rid);
    document.querySelector(`.doc-text mark[data-rid="${rid}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function irATarjeta(rid: string) {
    setActivo(rid);
    setFiltro("todos");
    setTimeout(() => document.getElementById(`c-${rid}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
  }

  const conteo = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of resultados) c[r.estado] = (c[r.estado] ?? 0) + 1;
    return c;
  }, [resultados]);

  const ordenados = useMemo(
    () =>
      [...resultados]
        .filter((r) => filtro === "todos" || r.estado === filtro)
        .sort((a, b) => ESTADO[a.estado].orden - ESTADO[b.estado].orden || GRAV[reqs[a.requisito_id]?.gravedad ?? "baja"] - GRAV[reqs[b.requisito_id]?.gravedad ?? "baja"]),
    [resultados, filtro, reqs],
  );

  const puntaje = doc?.auditoria && !progreso ? doc.auditoria.puntaje : null;

  return (
    <div className="app">
      <header>
        <h1>Auditor de datos personales <small>para pymes · Ley 19.628 modificada por la Ley 21.719 · exigible desde el 15-10-2027</small></h1>
        <span className="sp" />
        <div className="switch" role="radiogroup" aria-label="Proveedor de IA">
          <button role="radio" aria-checked={proveedor === "ollama"} className={proveedor === "ollama" ? "on" : ""}
            disabled={!!progreso} onClick={() => setProveedor("ollama")} title={health ? `Modelo local: ${health.ollama.modelo}` : ""}>
            🔒 Local (Ollama)
          </button>
          <button role="radio" aria-checked={proveedor === "claude"} className={proveedor === "claude" ? "on" : ""}
            disabled={!!progreso || !health?.claude.disponible} onClick={() => setProveedor("claude")}
            title={health?.claude.disponible ? `Modelo: ${health.claude.modelo}` : "Falta ANTHROPIC_API_KEY en backend/.env"}>
            ☁️ Claude
          </button>
        </div>
      </header>
      <div className={"privacidad" + (proveedor === "claude" ? " nube" : "")}>
        {proveedor === "ollama"
          ? "IA local: los documentos no salen de este computador."
          : `Claude (${health?.claude.modelo ?? "API de Anthropic"}): el texto del documento se envía a la API de Anthropic para analizarlo. No uses documentos con datos reales de personas sin autorización.`}
      </div>
      {aviso && <div className="banner">{aviso}</div>}
      {proveedor === "ollama" && health && !health.ollama.activo && <div className="banner">Ollama no está corriendo. Ábrelo (o ejecuta <code>ollama serve</code>) y recarga.</div>}
      {proveedor === "ollama" && health?.ollama.activo && !health.ollama.modeloListo && <div className="banner">Falta el modelo {health.ollama.modelo}. Ejecuta: <code>npm run modelo</code></div>}
      {error && <div className="banner err">{error}</div>}

      <main>
        {/* ---------- Gestor de documentos ---------- */}
        <nav>
          <div className="subir">
            <label>Tipo de documento</label>
            <select value={tipoSubida} onChange={(e) => setTipoSubida(e.target.value)}>
              {Object.entries(tipos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input ref={fileRef} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
            <button className="primary" onClick={() => fileRef.current?.click()}>Subir documento (TXT, MD, DOCX)</button>
            <button onClick={() => api.ejemplos().then(refrescar)}>Cargar documentos de ejemplo</button>
          </div>
          <h3>Documentos</h3>
          {docs.length === 0 && <div className="empty">Aún no hay documentos.</div>}
          <ul className="docs">
            {docs.map((d) => (
              <li key={d.id} className={doc?.id === d.id ? "sel" : ""} onClick={() => abrir(d.id)}>
                <div className="dn">{d.nombre}</div>
                <div className="dm">
                  <span>{tipos[d.tipo] ?? d.tipo}</span>
                  {d.auditado ? (
                    <b style={{ color: colorPuntaje(d.puntaje) }}>{d.puntaje ?? "—"}%</b>
                  ) : (
                    <span className="pend">sin auditar</span>
                  )}
                </div>
                <button className="x" title="Eliminar" onClick={(e) => { e.stopPropagation(); eliminar(d); }}>×</button>
              </li>
            ))}
          </ul>
        </nav>

        {/* ---------- Visor ---------- */}
        <section className="visor">
          {doc ? (
            <div className="page">
              <div className="page-head">
                <div>
                  <div className="titulo">{doc.nombre}</div>
                  <div className="sub">{tipos[doc.tipo]} · {doc.formato.toUpperCase()}</div>
                </div>
                <button className="primary" disabled={!!progreso} onClick={auditar}>
                  {progreso ? "Auditando…" : doc.auditoria ? "Volver a auditar" : "Auditar documento"}
                </button>
              </div>
              <Visor texto={doc.texto} resultados={resultados} activo={activo} onHover={setActivo} onClick={irATarjeta} />
            </div>
          ) : (
            <div className="vacio">Selecciona o sube un documento para auditarlo.</div>
          )}
        </section>

        {/* ---------- Panel de falencias ---------- */}
        <aside>
          {doc && (
            <>
              <div className="score">
                <div className="num" style={{ color: colorPuntaje(puntaje) }}>{puntaje === null ? "—" : `${puntaje}%`}</div>
                <div className="slabel">
                  cumplimiento estimado
                  <small>{doc.auditoria && !progreso ? `${doc.auditoria.resultados.length} requisitos · ${(doc.auditoria.duracion_ms / 1000).toFixed(0)} s · ${doc.auditoria.modelo}` : "sin auditar"}</small>
                </div>
              </div>
              {doc.auditoria?.advertencia && !progreso && <div className="banner adv">{doc.auditoria.advertencia}</div>}
              {progreso && (
                <div className="prog">
                  <div className="bar"><i style={{ width: progreso.total ? `${(100 * progreso.hechos) / progreso.total}%` : "5%" }} /></div>
                  <span>Revisando requisitos {progreso.hechos}/{progreso.total || "…"}</span>
                </div>
              )}
              {resultados.length > 0 && (
                <div className="chips">
                  <button className={filtro === "todos" ? "on" : ""} onClick={() => setFiltro("todos")}>Todos {resultados.length}</button>
                  {(Object.keys(ESTADO) as Estado[]).filter((k) => conteo[k]).map((k) => (
                    <button key={k} className={`c-${k}` + (filtro === k ? " on" : "")} onClick={() => setFiltro(k)}>{ESTADO[k].label} {conteo[k]}</button>
                  ))}
                </div>
              )}
              {ordenados.map((r) => {
                const q = reqs[r.requisito_id];
                return (
                  <div key={r.requisito_id} id={`c-${r.requisito_id}`} className={`card e-${r.estado}` + (activo === r.requisito_id ? " activo" : "")}
                    onMouseEnter={() => setActivo(r.requisito_id)} onMouseLeave={() => setActivo(null)}>
                    <div className="top">
                      <span className={`badge b-${r.estado}`}>{ESTADO[r.estado].label}</span>
                      {q && <span className="tag">gravedad {q.gravedad}</span>}
                      {q && <span className="tag art" title={q.verificar ? "Referencia pendiente de verificación legal" : ""}>{q.articulo}{q.verificar ? " ⚠" : ""}</span>}
                    </div>
                    <div className="rt">{q?.titulo ?? r.requisito_id}</div>
                    <p>{r.explicacion}</p>
                    {r.evidencias.length > 0 ? (
                      r.evidencias.map((ev, i) => <q key={i} onClick={() => irA(r.requisito_id)}>{ev}</q>)
                    ) : (
                      (r.estado === "no_cumple" || r.estado === "parcial") && <div className="ausente">No se encontró en el documento</div>
                    )}
                    {r.sugerencia && (
                      <div className="sug">
                        <div>Redacción sugerida:</div>
                        <span>{r.sugerencia}</span>
                        <button onClick={() => navigator.clipboard.writeText(r.sugerencia)}>Copiar</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
          <div className="disclaimer">Herramienta de apoyo: no reemplaza la revisión de un abogado. Las referencias con ⚠ están pendientes de verificación.</div>
        </aside>
      </main>
    </div>
  );
}
