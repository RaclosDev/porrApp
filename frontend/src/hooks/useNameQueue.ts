import { useRef, useState } from 'react';
import toast from 'react-hot-toast';

/**
 * La casilla de añadir gente seguida: se vacía al enviar, para escribir ya el siguiente nombre, y los nombres
 * salen de uno en uno. El que falla vuelve a la casilla; si ya se está escribiendo otro, se dice cuál falta.
 */
export function useNameQueue(send: (name: string) => Promise<boolean>) {
  const [name, setName] = useState('');
  const [waiting, setWaiting] = useState(0);
  const text = useRef('');
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const write = (next: string) => {
    text.current = next;
    setName(next);
  };
  return {
    name,
    write,
    /** Hay nombres enviándose. */
    pending: waiting > 0,
    /** Envía lo escrito, si hay algo; resuelve true si no queda ninguno sin añadir. */
    submit: () => {
      const clean = text.current.trim();
      if (!clean) return queue.current;
      write('');
      setWaiting((count) => count + 1);
      const sent = queue.current.then(async (before) => {
        const ok = await send(clean);
        if (!ok) {
          if (text.current) toast.error(`Falta ${clean}`);
          else write(clean);
        }
        setWaiting((count) => count - 1);
        if (queue.current === sent) queue.current = Promise.resolve(true);
        return before && ok;
      });
      queue.current = sent;
      return sent;
    },
  };
}
