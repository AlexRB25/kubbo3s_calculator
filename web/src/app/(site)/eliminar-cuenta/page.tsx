import { permanentRedirect } from "next/navigation";

/** The page the stores ask for lives in the landing; this address only leads there. */
export default function DeleteAccountInfoPage() {
  permanentRedirect(`${process.env.PB_LANDING_URL}/eliminar-cuenta`);
}
