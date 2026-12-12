import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { requisitosPara } from "./auditor.js";
import { generarJSON, type Proveedor } from "./proveedores.js";
import { enParalelo } from "./paralelo.js";
import { TIPOS_DOCUMENTO, type Documento, type Requisito, type Resultado } from "./tipos.js";

/**
 * Fase 2 — "Refinar": a partir de una auditoría, propone una reescritura de cada párrafo con falencias
 * y redacta las cláusulas que faltan. No modifica el documento: el usuario acepta o descarta cada propuesta.
 */

export interface Parrafo { desde: number; hasta: number; texto: string }

export interface Propuesta {
  id: string;
  tipo: "parrafo" | "faltantes";
  original: string; // texto exacto del documento a reemplazar ("" para cláusulas faltantes)
  propuesto: string;
  requisitos: string[];
  resumen: string;
  orden: number; // posición en el documento, para mostrar las propuestas en orden aunque lleguen en paralelo
  alertas: string[]; // frases problemáticas que la propuesta todavía contiene
}

/** Control determinista sobre lo que propone la IA (lista en data/frases_problema.json, compartida con el cliente). */
const FRASES_PROBLEMA = (
  JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "frases_problema.json"), "utf8")).frases as { patron: string; motivo: string }[]
).map((x) => [new RegExp(x.patron, "i"), x.motivo] as const);
export function alertasDe(texto: string): string[] {
  return FRASES_PROBLEMA.filter(([re]) => re.test(texto)).map(([, m]) => m);
}

export type EventoRefinar =
  | { tipo: "inicio"; total: number }
  | { tipo: "propuesta"; hechos: number; total: number; propuesta: Propuesta }
  | { tipo: "sin_cambios"; hechos: number; total: number }
  | { tipo: "fin" }
  | { tipo: "error"; mensaje: string };

/** Divide en párrafos (separados por línea en blanco), conservando la posición de cada uno. */
export function dividirParrafos(texto: string): Parrafo[] {
  const out: Parrafo[] = [];
  const re = /[^\n](?:[\s\S]*?)(?=\n\s*\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    const t = m[0].trim();
    if (t) out.push({ desde: m.index, hasta: m.index + m[0].length, texto: m[0] });
  }
  return out;
}

const PROBLEMA = (r: Resultado) => r.estado === "no_cumple" || r.estado === "parcial";

/** Agrupa las falencias por el párrafo donde está su evidencia; las que no tienen evidencia son omisiones. */
export function planificar(texto: string, resultados: Resultado[]) {
  const parrafos = dividirParrafos(texto);
  const porParrafo = new Map<number, Resultado[]>();
  const omisiones: Resultado[] = [];
  for (const r of resultados.filter(PROBLEMA)) {
    const idxs = new Set<number>();
    for (const ev of r.evidencias) {
      let from = 0, i: number;
      while ((i = texto.indexOf(ev, from)) !== -1) {
        parrafos.forEach((p, k) => { if (i < p.hasta && i + ev.length > p.desde) idxs.add(k); });
        from = i + ev.length;
      }
    }
    if (idxs.size === 0) omisiones.push(r);
    for (const k of idxs) porParrafo.set(k, [...(porParrafo.get(k) ?? []), r]);
  }
  return { parrafos, porParrafo, omisiones };
}

const SCHEMA = {
  type: "object",
  properties: {
    texto_nuevo: { type: "string" },
    resumen_cambios: { type: "string" },
  },
  required: ["texto_nuevo", "resumen_cambios"],
  additionalProperties: false,
} as const;

function sistema(tipoLabel: string) {
  return `Eres un redactor legal que ayuda a pymes chilenas a ajustar sus documentos a la ley de protección de datos personales (Ley 19.628 modificada por la Ley 21.719).
Tipo de documento: ${tipoLabel}

REGLAS
- Escribe en español de Chile, claro y sin jerga innecesaria, manteniendo el tono y el formato del documento (numeración, títulos, viñetas).
- Conserva toda la información original que sea lícita; solo cambia o agrega lo necesario para cumplir los requisitos indicados.
- No inventes datos concretos de la empresa (nombres, RUT, direcciones, correos, plazos internos, países): escríbelos entre corchetes para que la empresa los complete, por ejemplo [correo de contacto].
- Escribe como la empresa le habla al titular ("Puedes retirar tu consentimiento…", "Respondemos en…"). Nunca escribas instrucciones o recomendaciones sobre el documento ("Deberá informarse…", "Se debe indicar…", "Se recomienda…").
- Elimina o reemplaza las expresiones vagas o abusivas, aunque estén en el original: "otros fines que la empresa estime convenientes", "sin previo aviso", "cuando nos sea posible", "al seguir usando el sitio aceptas", "medidas razonables", "de forma indefinida", "libremente". Cámbialas por finalidades concretas, plazos concretos, consentimiento explícito y medidas específicas.
- "texto_nuevo": SOLO el texto final, listo para pegar. Sin comentarios, sin comillas y sin prefijos como "Texto:".
- "resumen_cambios": una frase que explique qué cambiaste y por qué.
- Responde SOLO con el JSON pedido.`;
}

const describir = (reqs: Requisito[], rs: Resultado[]) =>
  rs
    .map((r) => {
      const q = reqs.find((x) => x.id === r.requisito_id);
      return `- ${q?.titulo ?? r.requisito_id} (${q?.articulo ?? ""}): ${q?.obligacion ?? ""}\n  Problema detectado: ${r.explicacion}${r.sugerencia ? `\n  Idea de redacción: ${r.sugerencia}` : ""}`;
    })
    .join("\n");

const limpiar = (s: unknown) => String(s ?? "").trim().replace(/^(?:texto(?: nuevo)?|p[aá]rrafo(?: nuevo)?)\s*:\s*/i, "").trim();

export async function* refinar(doc: Documento, proveedor: Proveedor, signal: AbortSignal): AsyncGenerator<EventoRefinar> {
  const auditoria = doc.auditoria;
  if (!auditoria) throw new Error("El documento no está auditado");
  const reqs = requisitosPara(doc);
  const { parrafos, porParrafo, omisiones } = planificar(doc.texto, auditoria.resultados);
  const sys = sistema(TIPOS_DOCUMENTO[doc.tipo]);

  // Una tarea por párrafo con falencias, más una para las cláusulas omitidas.
  const tareas: (() => Promise<Propuesta | null>)[] = [...porParrafo.keys()]
    .sort((a, b) => a - b)
    .map((k) => async () => {
      const p = parrafos[k];
      const rs = porParrafo.get(k)!;
      const user = `Reescribe este PÁRRAFO del documento para que cumpla los requisitos indicados.\n\nPÁRRAFO:\n"""\n${p.texto.trim()}\n"""\n\nREQUISITOS QUE NO CUMPLE:\n${describir(reqs, rs)}`;
      const j = await generarJSON(proveedor, sys, user, SCHEMA, signal);
      const propuesto = limpiar(j?.texto_nuevo);
      if (!propuesto || propuesto === p.texto.trim()) return null;
      return {
        id: `p${k}`, tipo: "parrafo", original: p.texto.trim(), propuesto, orden: k,
        requisitos: rs.map((r) => r.requisito_id), resumen: limpiar(j?.resumen_cambios), alertas: alertasDe(propuesto),
      };
    });
  if (omisiones.length) {
    tareas.push(async () => {
      const titulos = parrafos.map((p) => p.texto.split("\n")[0]).filter((l) => /^\s*\d+[.)]/.test(l)).join("\n") || "(sin numeración)";
      const user = `El documento NO contiene nada sobre los siguientes requisitos. Redacta las cláusulas nuevas que faltan, listas para agregar al final del documento (usa títulos numerados que continúen la numeración existente).\n\nREQUISITOS OMITIDOS:\n${describir(reqs, omisiones)}\n\nTítulos actuales del documento:\n${titulos}`;
      const j = await generarJSON(proveedor, sys, user, SCHEMA, signal);
      const propuesto = limpiar(j?.texto_nuevo);
      if (!propuesto) return null;
      return {
        id: "faltantes", tipo: "faltantes", original: "", propuesto, orden: Number.MAX_SAFE_INTEGER,
        requisitos: omisiones.map((r) => r.requisito_id), resumen: limpiar(j?.resumen_cambios), alertas: alertasDe(propuesto),
      };
    });
  }

  const total = tareas.length;
  yield { tipo: "inicio", total };
  // Con Claude se piden varias propuestas a la vez; con Ollama (una GPU) de a una.
  let hechos = 0;
  for await (const propuesta of enParalelo(tareas, proveedor === "claude" ? 4 : 1)) {
    hechos++;
    if (propuesta) yield { tipo: "propuesta", hechos, total, propuesta };
    else yield { tipo: "sin_cambios", hechos, total };
  }
  yield { tipo: "fin" };
}
