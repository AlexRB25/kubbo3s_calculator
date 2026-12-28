import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Only the publishable key ships in the app. The secret key lives in the dashboard server.
export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url || 'https://sin-configurar.supabase.co', key || 'sin-configurar', {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh tokens only while the app is in the foreground.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

/** Public URL of a product image stored in the `products` bucket. */
export function imageUrl(path: string | null) {
  return path ? `${url}/storage/v1/object/public/products/${path}` : null;
}

/** Uploads a picked photo to the user's folder of the `products` bucket and returns its path. */
export async function uploadProductImage(userId: string, uri: string, mimeType = 'image/jpeg') {
  const body = await (await fetch(uri)).arrayBuffer();
  // Several photos can go up in the same millisecond: a random tail keeps their names apart.
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  // Each plan has room for the user's files and photos (plans.storage_mb).
  const left = await supabase.rpc('storage_left');
  if (!left.error && left.data !== null && left.data !== undefined && body.byteLength > Number(left.data)) {
    return { path, error: { message: noRoomText(Number(left.data)) } };
  }
  const { error } = await supabase.storage.from('products').upload(path, body, { contentType: mimeType });
  // Storage refuses an upload with a row-level security error once the plan's room is full.
  return { path, error: error && { ...error, message: /row-level security|violates/i.test(error.message) ? noRoomText(0) : error.message } };
}

function noRoomText(left: number) {
  return `Ya no te cabe en el espacio de tu plan (te quedan ${Math.max(0, left / 1048576).toFixed(1)} MB). Borra fotos que no uses o mejora tu plan.`;
}

/** Supabase auth error codes → message for the user. */
export function authErrorMessage(error: { code?: string; message: string }): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'Correo o contraseña incorrectos.';
    case 'user_already_exists':
    case 'email_exists':
      return 'Ya existe una cuenta con ese correo.';
    case 'weak_password':
      return 'La contraseña es demasiado débil. Usa al menos 8 caracteres.';
    case 'email_not_confirmed':
      return 'Confirma tu correo con el enlace que te enviamos antes de entrar.';
    case 'validation_failed':
      return 'Revisa el correo y la contraseña.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Demasiados intentos. Espera un momento y vuelve a probar.';
    case 'signup_disabled':
      return 'El registro de cuentas nuevas está desactivado.';
    case 'email_address_invalid':
      return 'Ese correo no parece válido.';
    case 'email_address_not_authorized':
      return 'El servidor de correo todavía no puede enviar mensajes a esa dirección.';
    default:
      // "Database error saving new user" is the signup trigger of schema.sql failing (or the schema not applied).
      if (/database error/i.test(error.message)) {
        return 'No se pudo crear tu perfil en la base de datos. Avísanos para revisarlo.';
      }
      if (/fetch|network/i.test(error.message)) return 'No se pudo conectar con el servidor. Revisa tu conexión.';
      // Unknown errors show Supabase's own text: a vague message here hides what has to be fixed.
      return `Algo salió mal: ${error.message}`;
  }
}
