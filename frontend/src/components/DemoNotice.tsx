import { useSyncExternalStore } from "react";
import { isWaking, onWakingChange } from "../api/demo";
import { Icon } from "./Icon";

export function DemoNotice() {
  const waking = useSyncExternalStore(onWakingChange, isWaking);
  return (
    <aside className="demo-notice" aria-label="Sobre esta demo">
      <Icon name="info" size={18} />
      <p>
        <strong>Demo con datos inventados.</strong> Solo tú ves tus cambios, que se borran en unas
        horas. No uses datos reales. La IA está apagada: el chat da el cálculo exacto.
      </p>
      <p role="status">
        {waking &&
          "El servidor gratuito está arrancando y puede tardar cerca de un minuto. Los datos aparecerán solos, no hace falta recargar."}
      </p>
    </aside>
  );
}
