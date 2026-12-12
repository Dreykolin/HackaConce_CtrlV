/** Semáforo de cumplimiento (paleta pastel moderno). Valores hex porque se usan en atributos SVG. */
export const SEMAFORO = { rojo: "#e5484d", ambar: "#f2a93b", verde: "#30a46c", gris: "#a3a6c2" } as const;

/** Color del puntaje: verde ≥ 80, ámbar ≥ 50, rojo bajo 50. */
export const colorPuntaje = (p: number | null) =>
  p === null ? SEMAFORO.gris : p >= 80 ? SEMAFORO.verde : p >= 50 ? SEMAFORO.ambar : SEMAFORO.rojo;

/** Versión oscura del semáforo, para texto (contraste legible sobre fondos claros). */
export const SEMAFORO_TEXTO = { rojo: "#c4323a", ambar: "#a8650d", verde: "#1d7a4c", gris: "#6e7191" } as const;
export const colorPuntajeTexto = (p: number | null) =>
  p === null ? SEMAFORO_TEXTO.gris : p >= 80 ? SEMAFORO_TEXTO.verde : p >= 50 ? SEMAFORO_TEXTO.ambar : SEMAFORO_TEXTO.rojo;
