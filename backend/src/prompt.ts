import type { Requisito } from "./tipos.js";

/**
 * El documento va en el mensaje de sistema y es idéntico en todas las llamadas de una auditoría:
 * así Ollama reutiliza el prefijo ya procesado y cada grupo de requisitos sale más rápido.
 */
export function systemPrompt(tipoLabel: string, texto: string) {
  return `Eres un auditor de cumplimiento de la ley chilena de protección de datos personales (Ley 19.628, modificada por la Ley 21.719). Revisas documentos de pequeñas y medianas empresas (pymes) y señalas falencias de forma clara y práctica.

Tipo de documento: ${tipoLabel}

CÓMO EVALUAR CADA REQUISITO
- "cumple": el documento satisface claramente el requisito.
- "parcial": lo aborda, pero de forma incompleta, ambigua o genérica.
- "no_cumple": no lo aborda (omisión) o contiene una cláusula que lo contradice.
- "no_aplica": el requisito no corresponde a este documento en particular.

REGLAS ESTRICTAS
- Evalúa SOLO contra el requisito que se te entrega, usando la descripción dada. No inventes obligaciones ni números de artículo.
- Para cada requisito, primero busca en el documento las frases relacionadas, luego explica y recién al final decide el estado.
- "evidencias": citas LITERALES del documento, copiadas carácter por carácter, de 3 a 25 palabras cada una. Si el documento tiene CUALQUIER cláusula relacionada con el requisito (que lo cumpla, lo cumpla a medias o lo contradiga), DEBES citarla. Solo deja la lista vacía si el documento no dice absolutamente nada sobre el tema. Nunca cites texto que no esté en el documento.
- "cumple" exige que el documento diga EXPLÍCITAMENTE lo que pide el requisito. Si no lo dice, no supongas que cumple.
- "explicacion": 1 o 2 frases para el dueño de una pyme, sin jerga innecesaria, que justifiquen el estado.
- "sugerencia": SOLO el texto final, listo para pegar en el documento, que haga cumplir el requisito. No antepongas instrucciones ni etiquetas como "Agregar:", "Reemplazar por:" o "Sugerencia:". Para datos que la empresa debe completar usa corchetes, por ejemplo [RUT de la empresa]. Si cumple, cadena vacía.
- "accion": cómo se aplica la sugerencia.
  · "reemplazar": la sugerencia sustituye a la PRIMERA evidencia (una cláusula contraria o incompleta). Debe leerse bien en ese lugar del documento, como reemplazo completo de esa frase, sin repetir texto que está fuera de la evidencia (títulos, frases vecinas).
  · "agregar": la sugerencia es un texto nuevo que falta en el documento (por ejemplo, una cláusula omitida). Escríbela como un párrafo completo, con título si corresponde.
  · "ninguna": cuando el estado es "cumple" o "no_aplica".
- Devuelve un resultado por cada requisito recibido, con su mismo "requisito_id".
- Responde SOLO con el JSON pedido.

DOCUMENTO A AUDITAR
"""
${texto}
"""`;
}

export function userPrompt(reqs: Requisito[]) {
  const lista = reqs
    .map(
      (r) =>
        `- requisito_id: ${r.id}\n  tema: ${r.tema}\n  referencia: ${r.articulo}\n  requisito: ${r.titulo}\n  obligación: ${r.obligacion}\n  qué buscar en el documento: ${r.que_buscar}`,
    )
    .join("\n");
  return `Evalúa el documento contra estos requisitos:\n${lista}`;
}

export function schemaGrupo(ids: string[]) {
  return {
    type: "object",
    properties: {
      resultados: {
        type: "array",
        items: {
          type: "object",
          // El orden importa: el modelo primero cita, luego razona y recién después decide el estado.
          properties: {
            requisito_id: { type: "string", enum: ids },
            evidencias: { type: "array", items: { type: "string" } },
            explicacion: { type: "string" },
            estado: { type: "string", enum: ["cumple", "parcial", "no_cumple", "no_aplica"] },
            sugerencia: { type: "string" },
            accion: { type: "string", enum: ["agregar", "reemplazar", "ninguna"] },
          },
          required: ["requisito_id", "evidencias", "explicacion", "estado", "sugerencia", "accion"],
          additionalProperties: false,
        },
      },
    },
    required: ["resultados"],
    additionalProperties: false,
  };
}
