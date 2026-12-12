import type { Documento, Estado, Requisito } from "./api";

const ETIQUETA: Record<Estado, string> = {
  no_cumple: "No cumple", parcial: "Parcial", cumple: "Cumple", no_aplica: "No aplica", sin_evaluar: "Sin evaluar",
};
const ORDEN: Record<Estado, number> = { no_cumple: 0, parcial: 1, sin_evaluar: 2, cumple: 3, no_aplica: 4 };
const GRAV = { alta: 0, media: 1, baja: 2 } as const;

/**
 * Informe de auditoría pensado para imprimir o guardar como PDF.
 * Solo se ve al imprimir (ver @media print en styles.css).
 */
export function Informe({ doc, tipo, reqs }: { doc: Documento; tipo: string; reqs: Record<string, Requisito> }) {
  const a = doc.auditoria;
  if (!a) return null;
  const rs = [...a.resultados].sort(
    (x, y) => ORDEN[x.estado] - ORDEN[y.estado] || GRAV[reqs[x.requisito_id]?.gravedad ?? "baja"] - GRAV[reqs[y.requisito_id]?.gravedad ?? "baja"],
  );
  const cuenta = (e: Estado) => a.resultados.filter((r) => r.estado === e).length;
  const fecha = new Date(a.fecha).toLocaleString("es-CL", { dateStyle: "long", timeStyle: "short" });

  return (
    <article className="informe">
      <header>
        <div className="inf-marca">§ Auditor de Datos Personales</div>
        <h1>Informe de auditoría</h1>
        <div className="inf-doc">{doc.nombre}</div>
        <div className="inf-meta">{tipo} · Auditado el {fecha} · Modelo: {a.modelo}</div>
      </header>

      <section className="inf-resumen">
        <div className="inf-puntaje">
          <b>{a.puntaje ?? "—"}%</b>
          <span>cumplimiento estimado</span>
        </div>
        <ul>
          <li><b>{cuenta("no_cumple")}</b> no cumple</li>
          <li><b>{cuenta("parcial")}</b> parcial</li>
          <li><b>{cuenta("cumple")}</b> cumple</li>
          {cuenta("no_aplica") > 0 && <li><b>{cuenta("no_aplica")}</b> no aplica</li>}
        </ul>
        {(a.historial?.length ?? 0) > 1 && <p>Evolución del puntaje: {a.historial!.join("% → ")}%</p>}
        <p className="inf-marco">Marco: Ley 19.628 modificada por la Ley 21.719 (exigible desde el 15-10-2027).</p>
      </section>

      <h2>Detalle por requisito</h2>
      {rs.map((r) => {
        const q = reqs[r.requisito_id];
        return (
          <section key={r.requisito_id} className={`inf-req i-${r.estado}`}>
            <div className="inf-req-h">
              <span className="inf-estado">{ETIQUETA[r.estado]}</span>
              <b>{q?.titulo ?? r.requisito_id}</b>
              <span className="inf-art">{q?.articulo}{q && ` · gravedad ${q.gravedad}`}</span>
            </div>
            {q && <p className="inf-oblig"><em>Obligación:</em> {q.obligacion}</p>}
            <p>{r.explicacion}</p>
            {r.evidencias.length > 0 && <blockquote>{r.evidencias[0]}</blockquote>}
            {r.sugerencia && <p className="inf-sug"><em>Redacción sugerida:</em> {r.sugerencia}</p>}
          </section>
        );
      })}

      <footer>
        Herramienta de apoyo basada en IA: no constituye asesoría legal. Revise los resultados con un abogado antes de usarlos.
      </footer>
    </article>
  );
}
