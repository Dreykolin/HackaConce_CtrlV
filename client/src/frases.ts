import datos from "../../data/frases_problema.json";

/** Misma lista que usa el backend: advierte si una propuesta conserva frases vagas o abusivas. */
const FRASES = datos.frases.map((x) => [new RegExp(x.patron, "i"), x.motivo] as const);
export const alertasDe = (texto: string) => FRASES.filter(([re]) => re.test(texto)).map(([, m]) => m);
