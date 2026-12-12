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
    const out: (string | { plano: string; desde: number } | Rango & { t: string })[] = [];
    let pos = 0;
    for (const r of rs) {
      if (r.from > pos) out.push({ plano: texto.slice(pos, r.from), desde: pos });
      out.push({ ...r, t: texto.slice(r.from, r.to) });
      pos = r.to;
    }
    if (pos < texto.length) out.push({ plano: texto.slice(pos), desde: pos });
    return out;
  }, [texto, resultados, resaltado]);

  return (
    <div className="doc-text">
      {partes.map((p, i) =>
        typeof p === "string" ? null : "plano" in p ? (
          <Plano key={i} texto={p.plano} alInicioDeLinea={p.desde === 0 || texto[p.desde - 1] === "\n"} esInicioDoc={p.desde === 0} />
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

/** Títulos: líneas numeradas ("1. Responsable"), "PRIMERO.", "Artículo 40." o en mayúsculas. */
const RE_TITULO = /^(\d+[.)]\s+\S.{0,80}|(?:PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|S[ÉE]PTIMO|OCTAVO|NOVENO|D[ÉE]CIMO)\.|Art[íi]culo \d+\.|T[ÍI]TULO [IVXLC\d]+\.?.{0,80})$/;
/** Línea "en mayúsculas": al menos 85% de sus letras lo son (tolera "SpA", "Ltda."). */
const esMayusculas = (l: string) => {
  if (l.length < 5 || l.length > 120) return false;
  const letras = l.match(/\p{L}/gu) ?? [];
  return letras.length >= 4 && letras.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / letras.length >= 0.85;
};

/**
 * Texto sin marcas: destaca el título del documento y los encabezados de sección,
 * solo cuando la línea completa queda dentro de este tramo (nunca altera el texto).
 */
function Plano({ texto, alInicioDeLinea, esInicioDoc }: { texto: string; alInicioDeLinea: boolean; esInicioDoc: boolean }) {
  const lineas = texto.split("\n");
  return (
    <>
      {lineas.map((l, i) => {
        const completa = (i > 0 || alInicioDeLinea) && i < lineas.length - 1;
        const sep = i < lineas.length - 1 ? "\n" : "";
        if (completa && esInicioDoc && i === 0 && esMayusculas(l.trim())) return <span key={i} className="doc-titulo">{l}{sep}</span>;
        if (completa && (RE_TITULO.test(l.trim()) || esMayusculas(l.trim()))) {
          // "PRIMERO. Objeto. El Proveedor…": solo se destaca el rótulo inicial
          const m = /^((?:PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|S[ÉE]PTIMO|OCTAVO|NOVENO|D[ÉE]CIMO)\.(?:\s[^.]{1,40}\.)?|Art[íi]culo \d+\.)(.*)$/.exec(l);
          if (m && m[2]) return <span key={i}><span className="doc-h">{m[1]}</span>{m[2]}{sep}</span>;
          return <span key={i} className="doc-h">{l}{sep}</span>;
        }
        // Rótulos al inicio de un párrafo largo ("PRIMERO. Objeto. …", "Artículo 40. …")
        if ((i > 0 || alInicioDeLinea)) {
          const m = /^((?:PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|S[ÉE]PTIMO|OCTAVO|NOVENO|D[ÉE]CIMO)\.(?:\s[^.]{1,40}\.)?|Art[íi]culo \d+\.)(.*)$/.exec(l);
          if (m) return <span key={i}><span className="doc-h">{m[1]}</span>{m[2]}{sep}</span>;
        }
        return <span key={i}>{l}{sep}</span>;
      })}
    </>
  );
}
