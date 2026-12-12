import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schemaGrupo, systemPrompt, userPrompt } from "./prompt.js";
import { TIPOS_DOCUMENTO, type Auditoria, type Documento, type Requisito, type Resultado } from "./tipos.js";

export const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
export const MODEL = process.env.MODEL ?? "qwen2.5:7b-instruct";
const TAM_GRUPO = 4; // requisitos por llamada: un modelo de 7B rinde mejor con pocos a la vez
const NUM_CTX = Number(process.env.NUM_CTX ?? 4096);
const MAX_CHARS = 9000; // ~2.500 tokens de documento: cabe en 4096 junto al prompt y la respuesta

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

async function evaluarGrupo(doc: Documento, texto: string, grupo: Requisito[], signal: AbortSignal): Promise<Resultado[]> {
  const ids = grupo.map((r) => r.id);
  const resp = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      format: schemaGrupo(ids),
      keep_alive: "30m",
      // 4096 de contexto deja el modelo 100% en una GPU de 6 GB; con 8192 una parte cae a CPU y es mucho más lento.
      options: { temperature: 0, num_ctx: NUM_CTX },
      messages: [
        { role: "system", content: systemPrompt(TIPOS_DOCUMENTO[doc.tipo], texto) },
        { role: "user", content: userPrompt(grupo) },
      ],
    }),
  });
  if (!resp.ok) throw new Error(`Ollama respondió ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
  const j: any = await resp.json();
  let parsed: any = {};
  try {
    parsed = JSON.parse(j.message?.content ?? "{}");
  } catch {
    /* salida no parseable */
  }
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
    return {
      requisito_id: req.id,
      estado,
      evidencias,
      explicacion,
      sugerencia: estado === "cumple" ? "" : String(b.sugerencia ?? ""),
    };
  });
}

export async function* auditar(doc: Documento, signal: AbortSignal): AsyncGenerator<Evento> {
  const t0 = Date.now();
  const reqs = requisitosPara(doc);
  const texto = doc.texto.slice(0, MAX_CHARS);
  const grupos: Requisito[][] = [];
  for (let i = 0; i < reqs.length; i += TAM_GRUPO) grupos.push(reqs.slice(i, i + TAM_GRUPO));

  yield { tipo: "inicio", total: reqs.length };
  const resultados: Resultado[] = [];
  for (const g of grupos) {
    const rs = await evaluarGrupo(doc, texto, g, signal);
    resultados.push(...rs);
    yield { tipo: "progreso", hechos: resultados.length, total: reqs.length, resultados: rs };
  }
  const auditoria: Auditoria = {
    fecha: new Date().toISOString(),
    modelo: MODEL,
    resultados,
    puntaje: calcularPuntaje(resultados),
    duracion_ms: Date.now() - t0,
  };
  yield { tipo: "fin", auditoria };
}
