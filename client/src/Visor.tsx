import { useMemo } from "react";
import type { Estado, Resultado } from "./api";

interface Rango { from: number; to: number; rid: string; estado: Estado | "nuevo" }
const PRIORIDAD: Record<string, number> = { nuevo: -1, no_cumple: 0, parcial: 1, cumple: 2 };

/** Ubica cada evidencia con indexOf (todas las ocurrencias). Nunca marca texto que no exista. */
function rangos(texto: string, resultados: Resultado[], resaltado?: string | null): Rango[] {
  const cand: Rango[] = [];
  // El texto recién insertado por una sugerencia se destaca por sobre todo lo demás.
  const i0 = resaltado ? texto.indexOf(resaltado) : -1;
  if (resaltado && i0 >= 0) cand.push({ from: i0, to: i0 + resaltado.length, rid: "__nuevo", estado: "nuevo" });
  for (const r of resultados) {
    if (!(r.estado in PRIORIDAD)) continue;
    for (const ev of r.evidencias) {
      let from = 0, i: number;
      while (ev && (i = texto.indexOf(ev, from)) !== -1) {
        cand.push({ from: i, to: i + ev.length, rid: r.requisito_id, estado: r.estado });
        from = i + ev.length;
      }
    }
  }
  // Si se solapan, gana la falencia más grave.
  cand.sort((a, b) => PRIORIDAD[a.estado] - PRIORIDAD[b.estado] || a.from - b.from);
  const ok: Rango[] = [];
  for (const c of cand) if (!ok.some((o) => c.from < o.to && o.from < c.to)) ok.push(c);
  return ok.sort((a, b) => a.from - b.from);
}

export function Visor(props: {
  texto: string;
  resultados: Resultado[];
  activo: string | null;
  resaltado?: string | null;
  onHover: (rid: string | null) => void;
  onClick: (rid: string) => void;
}) {
  const { texto, resultados, activo, resaltado } = props;
  const partes = useMemo(() => {
    const rs = rangos(texto, resultados, resaltado);
    const out: (string | Rango & { t: string })[] = [];
    let pos = 0;
    for (const r of rs) {
      if (r.from > pos) out.push(texto.slice(pos, r.from));
      out.push({ ...r, t: texto.slice(r.from, r.to) });
      pos = r.to;
    }
    if (pos < texto.length) out.push(texto.slice(pos));
    return out;
  }, [texto, resultados, resaltado]);

  return (
    <div className="doc-text">
      {partes.map((p, i) =>
        typeof p === "string" ? (
          <span key={i}>{p}</span>
        ) : (
          <mark
            key={i}
            data-rid={p.rid}
            className={`m-${p.estado}${activo === p.rid ? " activo" : ""}`}
            onMouseEnter={() => props.onHover(p.rid)}
            onMouseLeave={() => props.onHover(null)}
            onClick={() => props.onClick(p.rid)}
          >
            {p.t}
          </mark>
        ),
      )}
    </div>
  );
}
