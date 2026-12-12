import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schemaGrupo, systemPrompt, userPrompt } from "./prompt.js";
import { TIPOS_DOCUMENTO, type Auditoria, type Documento, type Requisito, type Resultado } from "./tipos.js";
import { generarJSON, modeloDe, tamGrupo, type Proveedor } from "./proveedores.js";

// Con Ollama (contexto de 4096) solo cabe ~2.500 tokens de documento; Claude no tiene ese límite práctico.
const MAX_CHARS_OLLAMA = Number(process.env.MAX_CHARS ?? 9000);

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

/** Base de conocimiento: se relee en cada auditoría para poder editarla sin reiniciar. */
export function cargarRequisitos(): Requisito[] {
  const j = JSON.parse(readFileSync(join(DATA, "requisitos.json"), "utf8"));
  return j.requisitos as Requisito[];
}

/** "Recuperación": requisitos que aplican a este tipo de documento. */
export const requisitosPara = (doc: Documento) => cargarRequisitos().filter((r) => r.tipos.includes(doc.tipo));

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Devuelve el fragmento EXACTO del documento que corresponde a la cita, o null.
 * Tolera diferencias de espacios/mayúsculas del modelo, pero siempre devuelve texto del documento.
 */
export function ubicarCita(texto: string, cita: string): string | null {
  const c = cita.trim().replace(/^["“«'…\.\s]+|["”»'…\.\s]+$/g, "");
  if (c.length < 8) return null;
  if (texto.includes(c)) return c;
  const tokens = c.split(/\s+/).filter(Boolean).map(esc);
  if (tokens.length < 2) return null;
  const m = new RegExp(tokens.join("\\s+"), "i").exec(texto);
  return m ? m[0] : null;
}

/** Quita prefijos de instrucción que a veces antepone el modelo ("Agregar:", "Reemplazar la evidencia con:", etc.). */
export function limpiarSugerencia(s: string): string {
  let t = s.trim();
  const prefijo = /^(?:(?:reemplazar|reemplaza|sustituir|agregar|añadir|agrega|sugerencia|redacci[oó]n sugerida|texto sugerido|nueva cl[aá]usula)\b[^:\n]{0,40}:)\s*/i;
  for (let i = 0; i < 2 && prefijo.test(t); i++) t = t.replace(prefijo, "");
  return t.replace(/^["“]|["”]$/g, "").trim();
}

export type Evento =
  | { tipo: "inicio"; total: number }
  | { tipo: "progreso"; hechos: number; total: number; resultados: Resultado[] }
  | { tipo: "fin"; auditoria: Auditoria }
  | { tipo: "error"; mensaje: string };

export function calcularPuntaje(rs: Resultado[]): number | null {
  const ap = rs.filter((r) => r.estado === "cumple" || r.estado === "parcial" || r.estado === "no_cumple");
  if (!ap.length) return null;
  const pts = ap.reduce((s, r) => s + (r.estado === "cumple" ? 1 : r.estado === "parcial" ? 0.5 : 0), 0);
  return Math.round((100 * pts) / ap.length);
}

async function evaluarGrupo(
  proveedor: Proveedor,
  doc: Documento,
  texto: string,
  grupo: Requisito[],
  signal: AbortSignal,
): Promise<Resultado[]> {
  const parsed = await generarJSON(
    proveedor,
    systemPrompt(TIPOS_DOCUMENTO[doc.tipo], texto),
    userPrompt(grupo),
    schemaGrupo(grupo.map((r) => r.id)),
    signal,
  );
  const brutos: any[] = Array.isArray(parsed.resultados) ? parsed.resultados : [];

  // Un resultado por requisito, en orden; si el modelo lo omitió, queda "sin_evaluar".
  return grupo.map((req) => {
    const b = brutos.find((x) => x?.requisito_id === req.id);
    if (!b) {
      return { requisito_id: req.id, estado: "sin_evaluar", evidencias: [], explicacion: "El modelo no evaluó este requisito. Vuelve a auditar o revísalo manualmente.", sugerencia: "" };
    }
    const evid = (Array.isArray(b.evidencias) ? b.evidencias : [])
      .filter((e: unknown): e is string => typeof e === "string")
      .map((e: string) => ubicarCita(texto, e))
      .filter((e: string | null): e is string => !!e);
    let estado: Resultado["estado"] = ["cumple", "parcial", "no_cumple", "no_aplica"].includes(b.estado) ? b.estado : "sin_evaluar";
    let explicacion = String(b.explicacion ?? "");
    const evidencias = [...new Set<string>(evid)];

    // Controles deterministas: no se acepta "cumple" sin respaldo verificable en el texto.
    if (estado === "cumple" && evidencias.length === 0) {
      estado = "no_cumple";
      explicacion = "No se encontró en el documento un texto que respalde este requisito.";
    } else if (estado === "cumple" && req.requiere && !new RegExp(req.requiere, "i").test(texto)) {
      estado = "no_cumple";
      explicacion = `El documento no contiene lo que exige el requisito (${req.titulo.toLowerCase()}).`;
    }
    const sugerencia = estado === "cumple" || estado === "no_aplica" ? "" : limpiarSugerencia(String(b.sugerencia ?? ""));
    // Solo se puede reemplazar si hay una evidencia real; si no, la sugerencia se agrega como texto nuevo.
    const accion: Resultado["accion"] = !sugerencia ? "ninguna" : b.accion === "reemplazar" && evidencias.length ? "reemplazar" : "agregar";
    return { requisito_id: req.id, estado, evidencias, explicacion, sugerencia, accion };
  });
}

export async function* auditar(doc: Documento, proveedor: Proveedor, signal: AbortSignal): AsyncGenerator<Evento> {
  const t0 = Date.now();
  const reqs = requisitosPara(doc);
  const recortar = proveedor === "ollama" && doc.texto.length > MAX_CHARS_OLLAMA;
  const texto = recortar ? doc.texto.slice(0, MAX_CHARS_OLLAMA) : doc.texto;
  const tam = tamGrupo(proveedor);
  const grupos: Requisito[][] = [];
  for (let i = 0; i < reqs.length; i += tam) grupos.push(reqs.slice(i, i + tam));

  yield { tipo: "inicio", total: reqs.length };
  const resultados: Resultado[] = [];
  for (const g of grupos) {
    const rs = await evaluarGrupo(proveedor, doc, texto, g, signal);
    resultados.push(...rs);
    yield { tipo: "progreso", hechos: resultados.length, total: reqs.length, resultados: rs };
  }
  const puntaje = calcularPuntaje(resultados);
  const auditoria: Auditoria = {
    fecha: new Date().toISOString(),
    proveedor,
    modelo: modeloDe(proveedor),
    resultados,
    puntaje,
    historial: puntaje === null ? [] : [puntaje],
    duracion_ms: Date.now() - t0,
    advertencia: recortar
      ? `El documento es largo: con el modelo local solo se auditaron los primeros ${MAX_CHARS_OLLAMA.toLocaleString("es-CL")} caracteres. Usa Claude para auditarlo completo.`
      : undefined,
  };
  yield { tipo: "fin", auditoria };
}

/** Re-evalúa solo algunos requisitos (por ejemplo, tras aplicar una sugerencia). */
export async function reauditar(doc: Documento, proveedor: Proveedor, ids: string[], signal: AbortSignal): Promise<Resultado[]> {
  const reqs = requisitosPara(doc).filter((r) => ids.includes(r.id));
  const texto = proveedor === "ollama" ? doc.texto.slice(0, MAX_CHARS_OLLAMA) : doc.texto;
  const out: Resultado[] = [];
  const tam = tamGrupo(proveedor);
  for (let i = 0; i < reqs.length; i += tam) out.push(...(await evaluarGrupo(proveedor, doc, texto, reqs.slice(i, i + tam), signal)));
  return out;
}

/**
 * Aplica la sugerencia de un resultado al texto.
 * "reemplazar" sustituye la primera evidencia; "agregar" añade un párrafo al final.
 */
export function aplicarSugerencia(texto: string, r: Resultado): { texto: string; insertado: string } {
  const insertado = limpiarSugerencia(r.sugerencia);
  const ev = r.evidencias[0];
  if (r.accion === "reemplazar" && ev && texto.includes(ev)) {
    return { texto: texto.replace(ev, () => insertado), insertado }; // función: evita que "return { texto: texto.replace(ev, insertado), insertado };" etc. se interpreten
  }
  return { texto: `${texto.trimEnd()}\n\n${insertado}`, insertado };
}

/**
 * Resultado determinista tras aplicar una corrección propuesta por la herramienta:
 * el requisito se considera resuelto sin volver a llamar a la IA. Se mantiene el control
 * de palabras clave del requisito ("requiere"): si el texto no lo contiene, queda parcial.
 */
export function resolverAplicado(texto: string, req: Requisito | undefined, rid: string, insertado: string): Resultado {
  const ok = !req?.requiere || new RegExp(req.requiere, "i").test(texto);
  return {
    requisito_id: rid,
    estado: ok ? "cumple" : "parcial",
    evidencias: insertado && texto.includes(insertado) ? [insertado] : [],
    explicacion: ok
      ? "Corregido por ti con la redacción propuesta. Completa los datos entre [corchetes] y usa «Verificar con IA» para confirmarlo."
      : `Se aplicó la redacción propuesta, pero el documento aún no incluye lo que exige el requisito (${req?.titulo.toLowerCase()}). Revísalo.`,
    sugerencia: "",
    accion: "ninguna",
    origen: "aplicado",
  };
}

/** Recalcula puntaje e historial tras cambios deterministas. */
export function actualizarPuntaje(a: Auditoria) {
  const previo = a.puntaje;
  a.puntaje = calcularPuntaje(a.resultados);
  // Si la auditoría es anterior al historial, el punto de partida es el puntaje previo
  const base = a.historial?.length ? a.historial : previo !== null ? [previo] : [];
  if (a.puntaje !== null) a.historial = [...base, a.puntaje].slice(-12);
  a.estimado = a.resultados.some((r) => r.origen === "aplicado");
}
