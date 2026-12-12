import { useState } from "react";
import type { Propuesta, Requisito } from "./api";
import { alertasDe } from "./frases";
import { Icono } from "./Inicio";

export type Decision = "pendiente" | "aceptada" | "descartada";
export interface PropuestaUI extends Propuesta {
  decision: Decision;
  editado: string; // el usuario puede ajustar la propuesta antes de aceptarla
}

/**
 * Revisión párrafo por párrafo como acordeón: cada propuesta muestra su resumen y,
 * al abrirla, el antes / después para comparar. Solo una abierta a la vez; al decidir,
 * se abre la siguiente pendiente.
 */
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
  const { progreso, reqs } = props;
  const propuestas = [...props.propuestas].sort((a, b) => a.orden - b.orden);
  const aceptadas = propuestas.filter((p) => p.decision === "aceptada").length;
  const [elegida, setElegida] = useState<string | null>(null);
  // Por defecto queda abierta la primera pendiente (o la que el usuario eligió)
  const abierta = elegida ?? propuestas.find((p) => p.decision === "pendiente")?.id ?? null;

  function decidir(p: PropuestaUI, d: Decision) {
    const nueva = p.decision === d ? "pendiente" : d;
    props.onCambiar(p.id, { decision: nueva });
    if (nueva !== "pendiente") {
      const sig = propuestas.find((x) => x.id !== p.id && x.decision === "pendiente");
      setElegida(sig?.id ?? "__ninguna");
    }
  }

  return (
    <div className="refinador">
      <div className="ref-head">
        <div>
          <b><Icono nombre="destello" tam={14} /> Refinar documento</b>
          <span>
            {progreso
              ? `Redactando propuestas ${progreso.hechos}/${progreso.total || "…"}`
              : propuestas.length
                ? `${aceptadas} de ${propuestas.length} aceptadas`
                : "No hay cambios que proponer."}
          </span>
        </div>
        {progreso && <div className="bar"><i style={{ width: progreso.total ? `${(100 * progreso.hechos) / progreso.total}%` : "5%" }} /></div>}
        {!progreso && propuestas.length > 0 && (
          <div className="ref-puntos" aria-hidden>
            {propuestas.map((p) => <i key={p.id} className={`rp-${p.decision}` + (p.id === abierta ? " actual" : "")} />)}
          </div>
        )}
      </div>

      {propuestas.map((p, n) => {
        const abiertaEsta = p.id === abierta;
        const alertas = p.decision !== "descartada" ? alertasDe(p.editado) : [];
        return (
          <div key={p.id} className={`prop d-${p.decision}` + (abiertaEsta ? " abierta" : "")}>
            <button className="prop-cab" aria-expanded={abiertaEsta} onClick={() => setElegida(abiertaEsta ? "__ninguna" : p.id)}>
              <span className={`prop-num n-${p.decision}`}>{p.decision === "aceptada" ? "✓" : p.decision === "descartada" ? "✕" : n + 1}</span>
              <span className="prop-cab-txt">
                <span className="prop-tipo">{p.tipo === "faltantes" ? "Cláusulas nuevas" : "Párrafo"} · {p.requisitos.map((id) => reqs[id]?.articulo ?? id).join(" · ")}</span>
                <span className="prop-res">{p.resumen || "Propuesta de redacción"}</span>
              </span>
              {alertas.length > 0 && <span className="prop-alerta-mini" title={alertas.join(" · ")}>⚠</span>}
              <span className="qr-chev" aria-hidden>›</span>
            </button>

            {abiertaEsta && (
              <div className="prop-cuerpo">
                {alertas.length > 0 && <div className="prop-alerta">⚠ Revisa antes de aceptar: {alertas.join(" · ")}</div>}
                <div className="prop-cols">
                  <div className="antes">
                    <label>Antes</label>
                    <div>{p.original || <em>(no existe en el documento)</em>}</div>
                  </div>
                  <div className="despues">
                    <label>Después {p.tipo === "faltantes" && "· se agrega al final"}</label>
                    <textarea value={p.editado} disabled={p.decision === "descartada"} onChange={(e) => props.onCambiar(p.id, { editado: e.target.value })} />
                  </div>
                </div>
              </div>
            )}

            <div className="prop-acc">
              <button className={p.decision === "aceptada" ? "on-ok" : ""} onClick={() => decidir(p, "aceptada")}>
                ✓ {p.decision === "aceptada" ? "Aceptada" : "Aceptar"}
              </button>
              <button className={p.decision === "descartada" ? "on-no" : ""} onClick={() => decidir(p, "descartada")}>
                ✕ {p.decision === "descartada" ? "Descartada" : "Descartar"}
              </button>
            </div>
          </div>
        );
      })}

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
