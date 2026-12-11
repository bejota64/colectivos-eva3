/**
 * Sesion compartida por las tres apps.
 *
 * Al abrir la app se intenta renovar la sesion con la cookie de refresco:
 * si la persona ya habia entrado, no tiene que escribir su contrasena de
 * nuevo. Cada app decide despues si el rol de la cuenta puede usarla
 * (la API igual lo vuelve a revisar en cada ruta).
 *
 * La cookie es UNA por navegador y la comparten las tres apps. Si en otra
 * pestaña se entra con otra cuenta o se sale, esta pestaña se entera al
 * tiro por un BroadcastChannel y lo dice, en vez de seguir mostrando la
 * cuenta anterior mientras la API ya atiende a la nueva (D-16).
 */
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  api,
  cuandoCambieLaCuenta,
  cuandoSePierdaLaSesion,
  fijarUsuario,
  guardarToken,
  renovarSesion,
  usuarioActual,
} from './api';
import { useNotificar } from './componentes/Notificacion';
import { preferencias } from './geo';
import type { Sesion, Usuario } from './tipos';

const CANAL = 'colectivos-sesion';
/** Claves de `preferencias` con datos de la cuenta, que se borran al cerrar sesión. */
const DATOS_DE_LA_CUENTA = ['recientes'];
type MensajeCanal = { tipo: 'entro'; id: string } | { tipo: 'salio' };

type Estado = { tipo: 'cargando' } | { tipo: 'sin-sesion' } | { tipo: 'con-sesion'; usuario: Usuario };

export interface DatosRegistro {
  nombre_completo: string;
  correo_electronico: string;
  contrasena: string;
  acepta_terminos: boolean;
}

interface ContextoSesion {
  estado: Estado;
  entrar(correo: string, contrasena: string): Promise<Usuario>;
  registrar(datos: DatosRegistro): Promise<Usuario>;
  salir(): Promise<void>;
  /** Para reflejar cambios del perfil (por ejemplo, el nombre) sin volver a entrar. */
  actualizarUsuario(cambios: Partial<Usuario>): void;
}

const Contexto = createContext<ContextoSesion | null>(null);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const notificar = useNotificar();
  const canal = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    cuandoSePierdaLaSesion(() => {
      fijarUsuario(null);
      setEstado({ tipo: 'sin-sesion' });
    });
    cuandoCambieLaCuenta((sesion) => {
      setEstado({ tipo: 'con-sesion', usuario: sesion.usuario });
      notificar(`Entraste con otra cuenta en otra pestaña: ahora estás como ${sesion.usuario.nombre_completo}.`);
    });
    let vigente = true;
    void renovarSesion().then((sesion) => {
      if (vigente) {
        setEstado(sesion ? { tipo: 'con-sesion', usuario: sesion.usuario } : { tipo: 'sin-sesion' });
      }
    });

    // Lo que hacen las otras pestañas del mismo sitio.
    if (typeof BroadcastChannel !== 'undefined') {
      const c = new BroadcastChannel(CANAL);
      c.addEventListener('message', (evento: MessageEvent<MensajeCanal>) => {
        const mensaje = evento.data;
        if (mensaje?.tipo === 'salio') {
          // La cookie ya no sirve: esta pestaña tambien sale, aunque su token dure unos minutos mas.
          guardarToken(null);
          fijarUsuario(null);
          setEstado({ tipo: 'sin-sesion' });
        } else if (mensaje?.tipo === 'entro' && mensaje.id !== usuarioActual()) {
          const antes = usuarioActual();
          // Si habia otra cuenta, renovarSesion avisa por cuandoCambieLaCuenta.
          void renovarSesion().then((sesion) => {
            if (vigente && sesion && antes === null) setEstado({ tipo: 'con-sesion', usuario: sesion.usuario });
          });
        }
      });
      canal.current = c;
    }
    return () => {
      vigente = false;
      canal.current?.close();
      canal.current = null;
    };
  }, [notificar]);

  const entrar = useCallback(async (correo: string, contrasena: string) => {
    const sesion = await api<Sesion>('/autenticacion/inicio-sesion', {
      metodo: 'POST',
      cuerpo: { correo_electronico: correo.trim(), contrasena },
    });
    guardarToken(sesion.token_acceso);
    fijarUsuario(sesion.usuario.id);
    canal.current?.postMessage({ tipo: 'entro', id: sesion.usuario.id } satisfies MensajeCanal);
    // El formulario desaparece con el foco en la contrasena: en Android el teclado se quedaba abierto.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setEstado({ tipo: 'con-sesion', usuario: sesion.usuario });
    return sesion.usuario;
  }, []);

  const registrar = useCallback(
    async (datos: DatosRegistro) => {
      await api('/autenticacion/registro', { metodo: 'POST', cuerpo: datos });
      return entrar(datos.correo_electronico, datos.contrasena);
    },
    [entrar],
  );

  const salir = useCallback(async () => {
    try {
      await api('/autenticacion/cierre-sesion', { metodo: 'POST' });
    } finally {
      guardarToken(null);
      fijarUsuario(null);
      // Lo que la cuenta dejó guardado solo en este teléfono (Parte 20: lugares recientes).
      for (const clave of DATOS_DE_LA_CUENTA) preferencias.guardar(clave, null);
      canal.current?.postMessage({ tipo: 'salio' } satisfies MensajeCanal);
      setEstado({ tipo: 'sin-sesion' });
    }
  }, []);

  const actualizarUsuario = useCallback((cambios: Partial<Usuario>) => {
    setEstado((actual) =>
      actual.tipo === 'con-sesion' ? { tipo: 'con-sesion', usuario: { ...actual.usuario, ...cambios } } : actual,
    );
  }, []);

  const valor = useMemo(
    () => ({ estado, entrar, registrar, salir, actualizarUsuario }),
    [estado, entrar, registrar, salir, actualizarUsuario],
  );
  return <Contexto value={valor}>{children}</Contexto>;
}

export function useSesion(): ContextoSesion {
  const contexto = use(Contexto);
  if (!contexto) {
    throw new Error('useSesion debe usarse dentro de ProveedorSesion');
  }
  return contexto;
}

/** Usuario con sesion. Solo se usa en pantallas que ya verificaron la sesion. */
export function useUsuario(): Usuario {
  const { estado } = useSesion();
  if (estado.tipo !== 'con-sesion') {
    throw new Error('No hay sesion');
  }
  return estado.usuario;
}
