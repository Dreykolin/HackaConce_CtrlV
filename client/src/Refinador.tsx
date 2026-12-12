import type { Propuesta, Requisito } from "./api";
import { alertasDe } from "./frases";

export type Decision = "pendiente" | "aceptada" | "descartada";
export interface PropuestaUI extends Propuesta {
  decision: Decision;
  editado: string; // el usuario puede ajustar la propuesta antes de aceptarla
}

/** Revisión párrafo por párrafo: antes / después, editar, aceptar o descartar. */
export function Refinador(props: {
  propuestas: PropuestaUI[];
  progreso: { hechos: number; total: number } | null;
  reqs: Record<string, Requisito>;
  onCambiar: (id: string, cambios: Partial<PropuestaUI>) => void;
  onAceptarTodo: () => void;
  onAplicar: () => void;
  onCancelar: () => void;
  aplicando: boolean;
}) {
  const { propuestas, progreso, reqs } = props;
  const aceptadas = propuestas.filter((p) => p.decision === "aceptada").length;

  return (
    <div className="refinador">
      <div className="ref-head">
        <div>
          <b>✨ Refinar documento</b>
          <span>
            {progreso
              ? `Redactando propuestas ${progreso.hechos}/${progreso.total || "…"}`
              : propuestas.length
                ? `${propuestas.length} propuestas · ${aceptadas} aceptadas`
                : "No hay cambios que proponer."}
          </span>
        </div>
        {progreso && <div className="bar"><i style={{ width: progreso.total ? `${(100 * progreso.hechos) / progreso.total}%` : "5%" }} /></div>}
      </div>

      {[...propuestas].sort((a, b) => a.orden - b.orden).map((p) => (
        <div key={p.id} className={`prop d-${p.decision}`}>
          <div className="prop-top">
            <span className="tag">{p.tipo === "faltantes" ? "Cláusulas nuevas" : "Párrafo"}</span>
            {p.requisitos.map((id) => (
              <span key={id} className="tag" title={reqs[id]?.titulo}>{reqs[id]?.articulo ?? id}</span>
            ))}
          </div>
          {p.resumen && <p className="prop-res">{p.resumen}</p>}
          {alertasDe(p.editado).length > 0 && p.decision !== "descartada" && (
            <div className="prop-alerta">
              ⚠ Revisa antes de aceptar: {alertasDe(p.editado).join(" · ")}
            </div>
          )}
          <div className="prop-cols">
            <div className="antes">
              <label>Antes</label>
              <div>{p.original || <em>(no existe en el documento)</em>}</div>
            </div>
            <div className="despues">
              <label>Después {p.tipo === "faltantes" && "· se agrega al final"}</label>
              <textarea
                value={p.editado}
                disabled={p.decision === "descartada"}
                onChange={(e) => props.onCambiar(p.id, { editado: e.target.value })}
              />
            </div>
          </div>
          <div className="prop-acc">
            <button className={p.decision === "aceptada" ? "on-ok" : ""} onClick={() => props.onCambiar(p.id, { decision: p.decision === "aceptada" ? "pendiente" : "aceptada" })}>
              ✓ {p.decision === "aceptada" ? "Aceptada" : "Aceptar"}
            </button>
            <button className={p.decision === "descartada" ? "on-no" : ""} onClick={() => props.onCambiar(p.id, { decision: p.decision === "descartada" ? "pendiente" : "descartada" })}>
              ✗ {p.decision === "descartada" ? "Descartada" : "Descartar"}
            </button>
          </div>
        </div>
      ))}

      <div className="ref-foot">
        <button onClick={props.onCancelar} disabled={props.aplicando}>Cancelar</button>
        <button onClick={props.onAceptarTodo} disabled={!!progreso || !propuestas.length || props.aplicando}>Aceptar todo</button>
        <button className="primary" onClick={props.onAplicar} disabled={!!progreso || !aceptadas || props.aplicando}>
          {props.aplicando ? "Aplicando…" : `Aplicar ${aceptadas} cambio${aceptadas === 1 ? "" : "s"} y re-auditar`}
        </button>
      </div>
    </div>
  );
}
