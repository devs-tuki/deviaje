"use client";

/** Imprimir o guardar como PDF (el navegador ofrece "Guardar como PDF" en el diálogo). */
export function PrintButton() {
  return (
    <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
      Descargar PDF / Imprimir
    </button>
  );
}
