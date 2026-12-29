import { useRef, useState } from 'react';
import toast from 'react-hot-toast';

/**
 * La casilla de añadir gente seguida: se vacía al enviar, para escribir ya el siguiente nombre, y los nombres
 * salen de uno en uno. El que falla vuelve a la casilla; si ya se está escribiendo otro, se dice cuál falta y
 * vuelve en cuanto quede libre.
 */
export function useNameQueue(send: (name: string) => Promise<boolean>) {
  const [name, setName] = useState('');
  const [waiting, setWaiting] = useState(0);
  const text = useRef('');
  const failed = useRef<string[]>([]);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const write = (next: string) => {
    text.current = next;
    setName(next);
  };
  /** Si falta alguno, vuelve a la casilla libre; resuelve true si no falta ninguno. */
  const complete = () => {
    if (failed.current.length === 0) return true;
    if (!text.current.trim()) write(failed.current.shift()!);
    return false;
  };
  return {
    name,
    write,
    /** Hay nombres enviándose. */
    pending: waiting > 0,
    /** Envía lo escrito, si hay algo; resuelve true si no queda ninguno sin añadir. */
    submit: () => {
      const clean = text.current.trim();
      if (!clean) return queue.current.then((before) => complete() && before);
      write('');
      setWaiting((count) => count + 1);
      const sent = queue.current.then(async (before) => {
        if (!(await send(clean))) {
          failed.current.push(clean);
          if (text.current) toast.error(`Falta ${clean}`);
        }
        setWaiting((count) => count - 1);
        if (queue.current === sent) queue.current = Promise.resolve(true);
        return complete() && before;
      });
      queue.current = sent;
      return sent;
    },
  };
}
