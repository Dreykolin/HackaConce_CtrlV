import { useEffect, useRef } from "react";
import type { Estado, Requisito, Resultado } from "./api";
import { Icono } from "./Inicio";

const ETIQUETA: Record<Estado, { label: string; glifo: string }> = {
  no_cumple: { label: "No cumple", glifo: "✕" },
  parcial: { label: "Parcial", glifo: "◐" },
  cumple: { label: "Cumple", glifo: "✓" },
  no_aplica: { label: "No aplica", glifo: "–" },
  sin_evaluar: { label: "Sin evaluar", glifo: "?" },
};

/**
 * Agrupa las citas por el párrafo del documento donde aparecen, para leerlas en su contexto.
 * Si varias citas caen en el mismo párrafo, se muestra una sola vez con todas resaltadas.
 */
function contextos(texto: string, citas: string[]) {
  const grupos = new Map<string, { ini: number; fin: number; rangos: [number, number][] }>();
  for (const cita of citas) {
    const i = texto.indexOf(cita);
    if (i < 0) continue;
    const ini = texto.lastIndexOf("\n\n", i) + 2 || 0;
    const finP = texto.indexOf("\n\n", i + cita.length);
    const fin = finP < 0 ? texto.length : finP;
    const k = `${ini}-${fin}`;
    const g = grupos.get(k) ?? { ini, fin, rangos: [] };
    g.rangos.push([i, i + cita.length]);
    grupos.set(k, g);
  }
  return [...grupos.values()].sort((a, b) => a.ini - b.ini).map((g) => {
    const partes: { t: string; marca: boolean }[] = [];
    let pos = g.ini;
    for (const [a, b] of g.rangos.sort((x, y) => x[0] - y[0])) {
      if (a < pos) continue; // se solapa con una cita anterior
      if (a > pos) partes.push({ t: texto.slice(pos, a), marca: false });
      partes.push({ t: texto.slice(a, b), marca: true });
      pos = b;
    }
    if (pos < g.fin) partes.push({ t: texto.slice(pos, g.fin), marca: false });
    return partes;
  });
}

/** Vista de detalle de un requisito, centrada sobre la pantalla. */
export function Detalle(props: {
  r: Resultado;
  req?: Requisito;
  texto: string;
  indice: number;
  total: number;
  puedeAplicar: boolean;
  aplicando: boolean;
  onAnterior: () => void;
  onSiguiente: () => void;
  onCerrar: () => void;
  onAplicar: () => void;
  onVerEnDocumento: () => void;
}) {
  const { r, req } = props;
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const falla = r.estado === "no_cumple" || r.estado === "parcial";
  const nivel = req ? { alta: 3, media: 2, baja: 1 }[req.gravedad] : 0;

  // Teclado: Esc cierra, ← → navegan. Se usa una referencia para no re-registrar en cada render.
  const acciones = useRef(props);
  acciones.current = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "Escape") acciones.current.onCerrar();
      if (e.key === "ArrowLeft") acciones.current.onAnterior();
      if (e.key === "ArrowRight") acciones.current.onSiguiente();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // El foco entra al diálogo al abrirlo (no en cada actualización).
  useEffect(() => { cerrarRef.current?.focus(); }, []);

  return (
    <div className="detalle-fondo" onMouseDown={(e) => e.target === e.currentTarget && props.onCerrar()}>
      <div className={`detalle e-${r.estado}`} role="dialog" aria-modal="true" aria-labelledby="detalle-titulo" key={r.requisito_id}>
        <header className="det-head">
          <span className={`estado-burbuja grande b-${r.estado}`} aria-hidden>{ETIQUETA[r.estado].glifo}</span>
          <div className="det-titulos">
            <span className={`det-estado t-${r.estado}`}>{ETIQUETA[r.estado].label}</span>
            {r.origen === "aplicado" && <span className="det-aplicado">✎ Corregido por ti</span>}
            <h2 id="detalle-titulo">{req?.titulo ?? r.requisito_id}</h2>
            <div className="item-meta">
              {req && <span className="art">{req.articulo}{req.verificar ? " ⚠" : ""}</span>}
              {req && (
                <span className={`gravedad g-${req.gravedad}`} title={`Gravedad ${req.gravedad}`}>
                  {[1, 2, 3].map((n) => <i key={n} className={n <= nivel ? "on" : ""} />)}
                  gravedad {req.gravedad}
                </span>
              )}
              {req && <span className="det-tema">{req.tema}</span>}
            </div>
          </div>
          <div className="det-nav">
            <button className="ghost" onClick={props.onAnterior} title="Anterior (←)" aria-label="Requisito anterior">‹</button>
            <span>{props.indice + 1} / {props.total}</span>
            <button className="ghost" onClick={props.onSiguiente} title="Siguiente (→)" aria-label="Requisito siguiente">›</button>
            <button ref={cerrarRef} className="ghost det-cerrar" onClick={props.onCerrar} title="Cerrar (Esc)" aria-label="Cerrar">×</button>
          </div>
        </header>

        <div className="det-cuerpo">
          <section className="det-col">
            {req && (
              <div className="det-ley">
                <h3>Qué exige la ley</h3>
                <p>{req.obligacion}</p>
                <h3>Qué buscamos en el documento</h3>
                <p>{req.que_buscar}</p>
              </div>
            )}
            <h3>Diagnóstico</h3>
            <p className="det-exp">{r.explicacion}</p>
          </section>

          <section className="det-col">
            <h3>En tu documento</h3>
            {r.evidencias.length ? (
              contextos(props.texto, r.evidencias).map((partes, i) => (
                <blockquote key={i} className="det-contexto">
                  {partes.map((p, j) => (p.marca ? <mark key={j} className={`m-${r.estado}`}>{p.t}</mark> : <span key={j}>{p.t}</span>))}
                </blockquote>
              ))
            ) : (
              <div className="det-ausente">⊘ El documento no dice nada sobre este requisito.</div>
            )}
            {r.evidencias.length > 0 && (
              <button className="link det-ver" onClick={props.onVerEnDocumento}>Ver en el documento →</button>
            )}

            {r.sugerencia && (
              <div className="propuesta det-prop">
                <div className="prop-t"><Icono nombre="destello" tam={13} /> Propuesta de redacción</div>
                <p>{r.sugerencia}</p>
                <div className="prop-btns">
                  {falla && (
                    <button className="primary" disabled={!props.puedeAplicar} onClick={props.onAplicar}>
                      {props.aplicando ? "Aplicando…" : r.accion === "reemplazar" ? "Reemplazar cláusula" : "Agregar al documento"}
                    </button>
                  )}
                  <button className="ghost" onClick={() => navigator.clipboard.writeText(r.sugerencia)}>Copiar</button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
