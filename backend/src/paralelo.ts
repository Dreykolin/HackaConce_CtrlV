/**
 * Ejecuta tareas asíncronas con un máximo de `limite` a la vez y entrega cada resultado
 * apenas termina (no en el orden original). Si una tarea falla, el error se propaga.
 */
export async function* enParalelo<T>(tareas: (() => Promise<T>)[], limite: number): AsyncGenerator<T> {
  const enCurso = new Map<number, Promise<{ i: number; valor: T }>>();
  let siguiente = 0;
  const lanzar = () => {
    const i = siguiente++;
    const p = tareas[i]().then((valor) => ({ i, valor }));
    p.catch(() => {}); // si otra tarea falla primero, esta no queda como rechazo sin manejar
    enCurso.set(i, p);
  };
  while (siguiente < tareas.length && enCurso.size < limite) lanzar();
  while (enCurso.size) {
    const { i, valor } = await Promise.race(enCurso.values());
    enCurso.delete(i);
    if (siguiente < tareas.length) lanzar();
    yield valor;
  }
}
