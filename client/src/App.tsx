import { useEffect, useMemo, useRef, useState } from "react";
import { api, type DocMeta, type Documento, type Estado, type Health, type Proveedor, type Requisito, type Resultado } from "./api";
import { Visor } from "./Visor";
import { Refinador, type PropuestaUI } from "./Refinador";
import { Informe } from "./Informe";
import { descargarDocx, descargarTxt } from "./exportar";
import { Burbujas, Icono, PortadaTipo, infoTipo } from "./Inicio";

const ESTADO: Record<Estado, { label: string; orden: number; glifo: string }> = {
  no_cumple: { label: "No cumple", orden: 0, glifo: "✕" },
  parcial: { label: "Parcial", orden: 1, glifo: "◐" },
  sin_evaluar: { label: "Sin evaluar", orden: 2, glifo: "?" },
  cumple: { label: "Cumple", orden: 3, glifo: "✓" },
  no_aplica: { label: "No aplica", orden: 4, glifo: "–" },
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
  /** Navegación: inicio (burbujas) → portada de un tipo → documento. */
  const [tipoSel, setTipoSel] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [proveedor, setProveedorState] = useState<Proveedor>(() => (localStorage.getItem("proveedor") as Proveedor) || "ollama");
  const setProveedor = (p: Proveedor) => { setProveedorState(p); localStorage.setItem("proveedor", p); };
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController>();
  const [aplicando, setAplicando] = useState<string | null>(null);
  const [recien, setRecien] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState("");
  const [refino, setRefino] = useState<PropuestaUI[] | null>(null);
  const [refProg, setRefProg] = useState<{ hechos: number; total: number } | null>(null);
  const [refAplicando, setRefAplicando] = useState(false);
  const ocupado = !!progreso || !!aplicando || !!refProg || refAplicando;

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
    setEditando(false);
    setRecien(null);
    setRefino(null);
    setRefProg(null);
    const d = await api.obtener(id);
    setDoc(d);
    setTipoSel(d.tipo);
    setResultados(d.auditoria?.resultados ?? []);
  }

  /** Cierra el documento y vuelve a la portada de su tipo (o al inicio si tipo es null). */
  function cerrarDoc(tipo: string | null) {
    abortRef.current?.abort();
    setProgreso(null);
    setRefino(null);
    setRefProg(null);
    setEditando(false);
    setDoc(null);
    setResultados([]);
    setTipoSel(tipo);
    refrescar();
  }

  async function subir(f: File, tipo: string = tipoSubida) {
    setError(null);
    try {
      const d = await api.subir(f, tipo);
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

  /** Aplica la sugerencia, re-evalúa solo ese requisito y muestra dónde quedó el texto nuevo. */
  async function aplicar(r: Resultado) {
    if (!doc) return;
    setAplicando(r.requisito_id);
    setError(null);
    try {
      const { documento, insertado } = await api.aplicar(doc.id, r.requisito_id, proveedor);
      setDoc(documento);
      setResultados(documento.auditoria?.resultados ?? []);
      setRecien(insertado);
      refrescar();
      setTimeout(() => document.querySelector(".doc-text mark.m-nuevo")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
      setTimeout(() => setRecien((x) => (x === insertado ? null : x)), 6000);
    } catch (e: any) {
      setError(e.message);
    }
    setAplicando(null);
  }

  /** Fase 2: pide propuestas de reescritura por párrafo (llegan en streaming). */
  async function refinar() {
    if (!doc) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setError(null);
    setRefino([]);
    setRefProg({ hechos: 0, total: 0 });
    try {
      await api.refinar(doc.id, proveedor, (e) => {
        if (e.tipo === "inicio") setRefProg({ hechos: 0, total: e.total });
        if (e.tipo === "sin_cambios") setRefProg({ hechos: e.hechos, total: e.total });
        if (e.tipo === "propuesta") {
          setRefProg({ hechos: e.hechos, total: e.total });
          setRefino((ps) => [...(ps ?? []), { ...e.propuesta, decision: "pendiente", editado: e.propuesta.propuesto }]);
        }
        if (e.tipo === "error") setError(e.mensaje);
      }, ac.signal);
    } catch (e: any) {
      if (!ac.signal.aborted) setError(e.message);
    }
    if (!ac.signal.aborted) setRefProg(null);
  }

  function cancelarRefino() {
    abortRef.current?.abort();
    setRefino(null);
    setRefProg(null);
  }

  /** Aplica las propuestas aceptadas al texto, lo guarda y vuelve a auditar. */
  async function aplicarRefino() {
    if (!doc || !refino) return;
    setRefAplicando(true);
    let texto = doc.texto;
    const omitidas: string[] = [];
    for (const p of refino.filter((x) => x.decision === "aceptada")) {
      const nuevo = p.editado.trim();
      if (p.tipo === "faltantes") texto = `${texto.trimEnd()}\n\n${nuevo}`;
      else if (texto.includes(p.original)) texto = texto.replace(p.original, () => nuevo);
      else omitidas.push(p.id);
    }
    try {
      const d = await api.guardarTexto(doc.id, texto);
      setDoc(d);
      setRefino(null);
      if (omitidas.length) setError(`${omitidas.length} propuesta(s) no se aplicaron porque el párrafo original ya no estaba en el texto.`);
      setRefAplicando(false);
      await auditar();
    } catch (e: any) {
      setError(e.message);
      setRefAplicando(false);
    }
  }

  async function guardarEdicion() {
    if (!doc) return;
    try {
      const d = await api.guardarTexto(doc.id, borrador);
      setDoc(d);
      setEditando(false);
      refrescar();
    } catch (e: any) {
      setError(e.message);
    }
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

  const [arrastrando, setArrastrando] = useState(false);
  const total = resultados.length;
  const problemas = (conteo.no_cumple ?? 0) + (conteo.parcial ?? 0);

  // El color del tipo de documento tiñe todo el espacio de trabajo (mismo lenguaje que las burbujas).
  const tipoActual = doc?.tipo ?? tipoSel;
  const tema = tipoActual
    ? ({ "--c1": infoTipo(tipoActual).c1, "--c2": infoTipo(tipoActual).c2 } as React.CSSProperties)
    : ({ "--c1": "#1e3a8a", "--c2": "#1e3a8a" } as React.CSSProperties);

  return (
    <div className="app" style={tema}>
      <header className="topbar">
        <div className="brand" role="button" tabIndex={0} title="Volver al inicio"
          onClick={() => !ocupado && cerrarDoc(null)} onKeyDown={(e) => e.key === "Enter" && !ocupado && cerrarDoc(null)}>
          <div className="logo" aria-hidden>§</div>
          <div>
            <h1>Auditor de Datos Personales</h1>
            <p>Ley 19.628 modificada por la Ley 21.719 · exigible desde el 15-10-2027</p>
          </div>
        </div>
        <nav className="migas" aria-label="Ubicación">
          <button onClick={() => !ocupado && cerrarDoc(null)} disabled={ocupado} className={!tipoActual ? "actual" : ""}>
            <Icono nombre="inicio" tam={14} /> Inicio
          </button>
          {tipoActual && (
            <>
              <span className="miga-sep" aria-hidden>›</span>
              <button onClick={() => doc && !ocupado && cerrarDoc(tipoActual)} disabled={ocupado} className={"miga-tipo" + (!doc ? " actual" : "")}>
                <span className="miga-punto" /> {infoTipo(tipoActual).corto}
              </button>
            </>
          )}
          {doc && (
            <>
              <span className="miga-sep" aria-hidden>›</span>
              <span className="actual miga-doc" title={doc.nombre}>{nombreCorto(doc.nombre)}</span>
            </>
          )}
        </nav>
        <div className="switch" role="radiogroup" aria-label="Proveedor de IA">
          <button role="radio" aria-checked={proveedor === "ollama"} className={proveedor === "ollama" ? "on" : ""}
            disabled={ocupado} onClick={() => setProveedor("ollama")} title={health ? `Modelo local: ${health.ollama.modelo}` : ""}>
            <span className="dot local" /> Local
          </button>
          <button role="radio" aria-checked={proveedor === "claude"} className={proveedor === "claude" ? "on" : ""}
            disabled={ocupado || !health?.claude.disponible} onClick={() => setProveedor("claude")}
            title={health?.claude.disponible ? `Modelo: ${health.claude.modelo}` : "Falta ANTHROPIC_API_KEY en backend/.env"}>
            <span className="dot nube" /> Claude
          </button>
        </div>
      </header>

      <div className={"privacidad" + (proveedor === "claude" ? " nube" : "")}>
        {proveedor === "ollama"
          ? <>🔒 <b>IA local</b> ({health?.ollama.modelo ?? "Ollama"}): los documentos no salen de este computador.</>
          : <>☁️ <b>Claude</b> ({health?.claude.modelo ?? "API de Anthropic"}): el texto se envía a Anthropic para analizarlo. No uses documentos con datos reales de personas sin autorización.</>}
      </div>
      {aviso && <div className="banner">{aviso}</div>}
      {proveedor === "ollama" && health && !health.ollama.activo && <div className="banner">Ollama no está corriendo. Ábrelo (o ejecuta <code>ollama serve</code>) y recarga.</div>}
      {proveedor === "ollama" && health?.ollama.activo && !health.ollama.modeloListo && <div className="banner">Falta el modelo {health.ollama.modelo}. Ejecuta: <code>npm run modelo</code></div>}
      {error && <div className="banner err">{error}<button className="cerrar" onClick={() => setError(null)}>×</button></div>}

      {!doc ? (
        <div className="home">
          {tipoSel ? (
            <PortadaTipo
              tipo={tipoSel}
              label={tipos[tipoSel] ?? tipoSel}
              docs={docs.filter((d) => d.tipo === tipoSel)}
              reqs={Object.values(reqs).filter((r) => r.tipos.includes(tipoSel))}
              onVolver={() => setTipoSel(null)}
              onAbrir={abrir}
              onSubir={(f) => subir(f, tipoSel)}
              onEliminar={eliminar}
              onEjemplos={() => api.ejemplos().then(refrescar)}
            />
          ) : (
            <Burbujas tipos={tipos} docs={docs} onElegir={setTipoSel} onEjemplos={() => api.ejemplos().then(refrescar)} />
          )}
        </div>
      ) : (
      <main>
        {/* ---------- Gestor de documentos ---------- */}
        <nav
          className={"sidebar" + (arrastrando ? " drag" : "")}
          onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setArrastrando(false); }}
          onDrop={(e) => { e.preventDefault(); setArrastrando(false); const f = e.dataTransfer.files?.[0]; if (f) subir(f, doc.tipo); }}
        >
          <button className="volver" disabled={ocupado} onClick={() => cerrarDoc(doc.tipo)}>
            ← <span className="volver-ico" style={{ color: infoTipo(doc.tipo).c1 }}><Icono nombre={infoTipo(doc.tipo).icono} tam={16} /></span> {infoTipo(doc.tipo).corto}
          </button>
          <div className="side-head">
            <h3>{infoTipo(doc.tipo).corto} <span>{docs.filter((d) => d.tipo === doc.tipo).length}</span></h3>
          </div>
          <button className="agregar" onClick={() => fileRef.current?.click()}
            title={`Agregar ${(tipos[doc.tipo] ?? "documento").toLowerCase()} (TXT, MD o DOCX). También puedes arrastrar el archivo aquí.`}
            aria-label="Agregar documento">
            +
          </button>
          <input ref={fileRef} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => e.target.files?.[0] && subir(e.target.files[0], doc.tipo)} />
          {arrastrando && <div className="soltar">Suelta el archivo para agregarlo</div>}
          <ul className="docs">
            {docs.filter((d) => d.tipo === doc.tipo).map((d) => (
              <li key={d.id} className={doc?.id === d.id ? "sel" : ""} onClick={() => abrir(d.id)}>
                <div className="doc-ico" aria-hidden>{d.formato === "docx" ? "W" : "≡"}</div>
                <div className="doc-info">
                  <div className="dn" title={d.nombre}>{nombreCorto(d.nombre)}</div>
                  <div className="dm">{d.formato.toUpperCase()} · {d.palabras} palabras</div>
                </div>
                {d.auditado ? (
                  <MiniAro valor={d.puntaje} />
                ) : (
                  <span className="pill gris">nuevo</span>
                )}
                <button className="x" title="Eliminar" onClick={(e) => { e.stopPropagation(); eliminar(d); }}>×</button>
              </li>
            ))}
          </ul>
        </nav>

        {/* ---------- Documento ---------- */}
        <section className="visor">
          {doc ? (
            <div className="page">
              <div className="toolbar">
                <div className="tb-ico" aria-hidden><Icono nombre={infoTipo(doc.tipo).icono} tam={20} /></div>
                <div className="tb-title">
                  <div className="titulo" title={doc.nombre}>{nombreCorto(doc.nombre)}</div>
                  <div className="sub">{tipos[doc.tipo]} · {doc.formato.toUpperCase()} · {doc.texto.split(/\s+/).filter(Boolean).length} palabras</div>
                </div>
                <div className="acciones">
                  {editando ? (
                    <>
                      <button onClick={() => setEditando(false)}>Cancelar</button>
                      <button className="primary" onClick={guardarEdicion}>Guardar cambios</button>
                    </>
                  ) : (
                    <>
                      <button className="ghost" disabled={ocupado || !!refino} onClick={() => { setBorrador(doc.texto); setEditando(true); }}><Icono nombre="lapiz" tam={15} /> Editar</button>
                      {doc.auditoria && !doc.auditoria.desactualizada && problemas > 0 && (
                        <button className="refinar" disabled={ocupado || !!refino} onClick={refinar} title="La IA reescribe cada párrafo con falencias; tú aceptas o descartas cada cambio">
                          <Icono nombre="destello" tam={15} /> Refinar
                        </button>
                      )}
                      <button className="primary" disabled={ocupado || !!refino} onClick={auditar}>
                        {progreso ? <><span className="girando"><Icono nombre="recarga" tam={15} /></span> Auditando…</> : doc.auditoria ? <><Icono nombre="recarga" tam={15} /> Re-auditar</> : <><Icono nombre="play" tam={14} /> Auditar</>}
                      </button>
                      <details className="exportar">
                        <summary aria-label="Exportar" title="Exportar"><Icono nombre="descarga" tam={16} /></summary>
                        <div className="menu" onClick={(e) => (e.currentTarget.parentElement as HTMLDetailsElement).removeAttribute("open")}>
                          <button disabled={!doc.auditoria || ocupado} onClick={() => window.print()}>
                            <b>Informe de auditoría</b><span>Imprimir o guardar como PDF</span>
                          </button>
                          <button onClick={() => descargarDocx(doc).catch((e) => setError(`No se pudo generar el Word: ${e.message}`))}>
                            <b>Documento en Word (.docx)</b><span>Con los [campos a completar] resaltados</span>
                          </button>
                          <button onClick={() => descargarTxt(doc)}>
                            <b>Documento en texto (.txt)</b><span>Texto plano</span>
                          </button>
                        </div>
                      </details>
                    </>
                  )}
                </div>
              </div>
              <Pasos doc={doc} refinando={!!refino} />
              {doc.auditoria?.desactualizada && !editando && !progreso && (
                <div className="banner adv">Editaste el texto después de auditar: vuelve a auditar para actualizar el puntaje.</div>
              )}
              {refino ? (
                <Refinador
                  propuestas={refino}
                  progreso={refProg}
                  reqs={reqs}
                  aplicando={refAplicando}
                  onCambiar={(id, c) => setRefino((ps) => ps && ps.map((p) => (p.id === id ? { ...p, ...c } : p)))}
                  onAceptarTodo={() => setRefino((ps) => ps && ps.map((p) => (p.decision === "pendiente" ? { ...p, decision: "aceptada" } : p)))}
                  onAplicar={aplicarRefino}
                  onCancelar={cancelarRefino}
                />
              ) : editando ? (
                <textarea className="editor" value={borrador} onChange={(e) => setBorrador(e.target.value)} spellCheck={false} />
              ) : (
                <>
                  {resultados.length > 0 && (
                    <div className="leyenda">
                      <span><i className="l-no" />No cumple</span>
                      <span><i className="l-par" />Parcial</span>
                      <span><i className="l-ok" />Cumple</span>
                      <span className="hint">Pasa el mouse o haz clic en una marca para ver la falencia</span>
                    </div>
                  )}
                  <Visor texto={doc.texto} resultados={resultados} activo={activo} resaltado={recien} onHover={setActivo} onClick={irATarjeta} />
                </>
              )}
            </div>
          ) : (
            <div className="hero">
              <div className="logo grande" aria-hidden>§</div>
              <h2>Revisa tus documentos frente a la nueva ley de datos personales</h2>
              <p>Pensado para pymes: detecta falencias, explica por qué importan y propone una redacción que cumpla.</p>
              <ol className="steps">
                <li><b>1. Sube</b><span>tu política de privacidad, contrato con proveedor, formulario o reglamento interno.</span></li>
                <li><b>2. Audita</b><span>contra {Object.keys(reqs).length || "los"} requisitos de la ley, con el artículo de cada uno.</span></li>
                <li><b>3. Refina</b><span>párrafo por párrafo: la IA propone, tú decides.</span></li>
              </ol>
              <button className="primary" onClick={() => api.ejemplos().then(refrescar)}>Cargar documentos de ejemplo</button>
            </div>
          )}
        </section>

        {/* ---------- Resultados ---------- */}
        <aside className="panel">
          {doc ? (
            <>
              <div className="score">
                <Anillo valor={puntaje} />
                <div className="score-info">
                  <div className="score-t">Cumplimiento estimado</div>
                  {progreso ? (
                    <>
                      <div className="bar"><i style={{ width: progreso.total ? `${(100 * progreso.hechos) / progreso.total}%` : "5%" }} /></div>
                      <small>Revisando requisitos {progreso.hechos}/{progreso.total || "…"}</small>
                    </>
                  ) : doc.auditoria ? (
                    <>
                      <div className="mini-barras">
                        {(["no_cumple", "parcial", "cumple"] as Estado[]).map((k) => (
                          <i key={k} className={`mb-${k}`} style={{ flex: conteo[k] ?? 0 }} title={`${ESTADO[k].label}: ${conteo[k] ?? 0}`} />
                        ))}
                      </div>
                      <small>{total} requisitos · {(doc.auditoria.duracion_ms / 1000).toFixed(0)} s · {doc.auditoria.modelo}</small>
                    </>
                  ) : (
                    <small>Aún no auditado. Presiona <b>Auditar</b>.</small>
                  )}
                </div>
              </div>

              {!progreso && (doc.auditoria?.historial?.length ?? 0) > 1 && (
                <div className="historial" title="Evolución del puntaje a medida que corriges el documento">
                  <span className="h-t">Evolución</span>
                  {doc.auditoria!.historial!.map((p, i) => (
                    <span key={i} style={{ color: colorPuntaje(p) }}>{i > 0 && <em>→</em>}{p}%</span>
                  ))}
                  <b className="delta pop" key={doc.auditoria!.historial!.length}>{signo(doc.auditoria!.historial!.at(-1)! - doc.auditoria!.historial![0])}</b>
                </div>
              )}
              {doc.auditoria?.advertencia && !progreso && <div className="banner adv">{doc.auditoria.advertencia}</div>}

              {resultados.length > 0 && (
                <div className="chips">
                  <button className={filtro === "todos" ? "on" : ""} onClick={() => setFiltro("todos")}>Todos <b>{total}</b></button>
                  {(Object.keys(ESTADO) as Estado[]).filter((k) => conteo[k]).map((k) => (
                    <button key={k} className={`c-${k}` + (filtro === k ? " on" : "")} onClick={() => setFiltro(k)}>{ESTADO[k].label} <b>{conteo[k]}</b></button>
                  ))}
                </div>
              )}

              {ordenados.map((r, i) => {
                const q = reqs[r.requisito_id];
                const falla = r.estado === "no_cumple" || r.estado === "parcial";
                return (
                  <div key={r.requisito_id} id={`c-${r.requisito_id}`}
                    className={`card aparecer e-${r.estado}` + (activo === r.requisito_id ? " activo" : "") + (falla ? "" : " compacta")}
                    style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
                    onMouseEnter={() => setActivo(r.requisito_id)} onMouseLeave={() => setActivo(null)}>
                    <div className="card-h">
                      <span className={`badge b-${r.estado}`}><i aria-hidden>{ESTADO[r.estado].glifo}</i>{ESTADO[r.estado].label}</span>
                      <div className="rt">{q?.titulo ?? r.requisito_id}</div>
                    </div>
                    <div className="meta">
                      {q && <span title={q.obligacion}>{q.articulo}{q.verificar ? " ⚠" : ""}</span>}
                      {q && falla && <span className={`grav g-${q.gravedad}`}>gravedad {q.gravedad}</span>}
                    </div>
                    {falla || activo === r.requisito_id ? (
                      <>
                        <p>{r.explicacion}</p>
                        {r.evidencias.length > 0 ? (
                          r.evidencias.slice(0, 2).map((ev, i) => <q key={i} onClick={() => irA(r.requisito_id)} title="Ver en el documento">{ev}</q>)
                        ) : (
                          falla && <div className="ausente">⊘ No aparece en el documento</div>
                        )}
                        {r.sugerencia && (
                          <div className="sug">
                            <div className="sug-t">Redacción sugerida</div>
                            <span>{r.sugerencia}</span>
                            <div className="sug-acc">
                              {falla && (
                                <button className="primary" disabled={ocupado || editando || !!refino} onClick={() => aplicar(r)}>
                                  {aplicando === r.requisito_id ? "Aplicando…" : r.accion === "reemplazar" ? "Reemplazar cláusula" : "Agregar al documento"}
                                </button>
                              )}
                              <button onClick={() => navigator.clipboard.writeText(r.sugerencia)}>Copiar</button>
                            </div>
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>
                );
              })}
            </>
          ) : (
            <div className="panel-vacio">Los resultados de la auditoría aparecerán aquí.</div>
          )}
        </aside>
      </main>
      )}
      <PieDePagina proveedor={proveedor} health={health} totalRequisitos={Object.keys(reqs).length} />
      {doc?.auditoria && <Informe doc={doc} tipo={tipos[doc.tipo] ?? doc.tipo} reqs={reqs} />}
    </div>
  );
}

const signo = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** Indicador circular del puntaje. */
function Anillo({ valor }: { valor: number | null }) {
  const r = 30, c = 2 * Math.PI * r;
  const mostrado = useContador(valor);
  const pct = mostrado ?? 0;
  return (
    <svg className="anillo" viewBox="0 0 76 76" role="img" aria-label={valor === null ? "Sin puntaje" : `${valor}% de cumplimiento`}>
      <circle cx="38" cy="38" r={r} className="anillo-bg" />
      {valor !== null && (
        <circle cx="38" cy="38" r={r} className="anillo-fg" stroke={colorPuntaje(valor)}
          strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 38 38)" />
      )}
      <text x="38" y="43" textAnchor="middle" fill={colorPuntaje(valor)}>{mostrado === null ? "—" : `${mostrado}%`}</text>
    </svg>
  );
}

/** Indicador del flujo: Auditar → Refinar → Re-auditar. */
function Pasos({ doc, refinando }: { doc: Documento; refinando: boolean }) {
  const auditado = !!doc.auditoria;
  const refinado = (doc.auditoria?.historial?.length ?? 0) > 1;
  const pasos = [
    { t: "Auditar", hecho: auditado, actual: !auditado },
    { t: "Refinar", hecho: refinado, actual: auditado && (refinando || !refinado) },
    { t: "Re-auditar", hecho: refinado && !doc.auditoria?.desactualizada, actual: !!doc.auditoria?.desactualizada },
  ];
  return (
    <ol className="pasos">
      {pasos.map((p, i) => (
        <li key={p.t} className={(p.hecho ? "hecho" : "") + (p.actual && !p.hecho ? " actual" : "")}>
          <span>{p.hecho ? "✓" : i + 1}</span>{p.t}
        </li>
      ))}
    </ol>
  );
}

/** Barra de estado al pie de todas las pantallas: IA en uso, aviso legal y créditos. */
function PieDePagina({ proveedor, health, totalRequisitos }: { proveedor: Proveedor; health: Health | null; totalRequisitos: number }) {
  const estado = !health
    ? { ok: null, txt: "Conectando…" }
    : proveedor === "ollama"
      ? health.ollama.activo
        ? health.ollama.modeloListo
          ? { ok: true, txt: "Ollama conectado", modelo: health.ollama.modelo }
          : { ok: false, txt: `Falta el modelo ${health.ollama.modelo}` }
        : { ok: false, txt: "Ollama no responde" }
      : health.claude.disponible
        ? { ok: true, txt: "Claude conectado", modelo: health.claude.modelo }
        : { ok: false, txt: "Claude sin API key" };
  return (
    <footer className="pie" role="contentinfo">
      <span className="pie-estado" title={proveedor === "ollama" ? "IA local: los documentos no salen del computador" : "API de Anthropic"}>
        <i className={estado.ok === null ? "esperando" : estado.ok ? "ok" : "mal"} />
        {estado.txt}
        {"modelo" in estado && <span className="pie-modelo">· {estado.modelo}</span>}
      </span>
      <span className="pie-aviso">Herramienta de apoyo: no reemplaza la revisión de un abogado.</span>
      <span className="pie-der">
        <span title="Base de conocimiento: data/requisitos.json">Ley 19.628 · Ley 21.719 · {totalRequisitos || "—"} requisitos</span>
        <span className="pie-sep" aria-hidden>·</span>
        <span>Equipo <b>Ctrl V</b> · HackaConce</span>
      </span>
    </footer>
  );
}

/** Quita el prefijo del tipo ("Política de privacidad — Tienda X" → "Tienda X") cuando la lista ya está filtrada por tipo. */
export function nombreCorto(nombre: string) {
  const i = nombre.indexOf(" — ");
  return i > 0 && i < 60 ? nombre.slice(i + 3) : nombre;
}

/** Anima un número desde su valor anterior hasta el nuevo (el puntaje "sube" en vivo). */
function useContador(valor: number | null, ms = 900) {
  const [mostrado, setMostrado] = useState<number | null>(valor);
  const previo = useRef<number>(0);
  useEffect(() => {
    if (valor === null) { setMostrado(null); return; }
    const reducido = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const desde = previo.current;
    previo.current = valor;
    if (reducido || desde === valor) { setMostrado(valor); return; }
    const t0 = performance.now();
    let raf = 0;
    const paso = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const suave = 1 - Math.pow(1 - k, 3);
      setMostrado(Math.round(desde + (valor - desde) * suave));
      if (k < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [valor, ms]);
  return mostrado;
}

/** Anillo pequeño para la barra lateral (mismo lenguaje que las burbujas). */
function MiniAro({ valor }: { valor: number | null }) {
  const r = 13, c = 2 * Math.PI * r;
  return (
    <svg className="mini-aro" viewBox="0 0 32 32" role="img" aria-label={valor === null ? "Sin puntaje" : `${valor}%`}>
      <circle cx="16" cy="16" r={r} className="ma-bg" />
      {valor !== null && (
        <circle cx="16" cy="16" r={r} className="ma-fg" stroke={colorPuntaje(valor)}
          strokeDasharray={`${(valor / 100) * c} ${c}`} transform="rotate(-90 16 16)" />
      )}
      <text x="16" y="19.5" textAnchor="middle" fill={colorPuntaje(valor)}>{valor ?? "—"}</text>
    </svg>
  );
}
