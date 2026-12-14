import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { X, MapPin, ExternalLink, Copy, Check, Navigation } from 'lucide-react';
import { Place } from '../../types/place';
import { iosSpringMomentum } from '../../utils/physics';

interface PlaceMapModalProps {
  place: Place;
  onClose: () => void;
}

const buildEmbedMapUrl = (place: Place): string => {
  // Si mapsUrl ya tiene ?q=... explícito (no es enlace corto goo.gl), lo aprovechamos directo
  try {
    const parsedUrl = new URL(place.mapsUrl);
    const explicitQuery = parsedUrl.searchParams.get('q');
    if (explicitQuery && explicitQuery.trim().length > 0) {
      return `https://maps.google.com/maps?q=${encodeURIComponent(
        explicitQuery.trim()
      )}&hl=es&z=16&output=embed`;
    }
  } catch {
    // Continuar con dirección del catálogo
  }

  // Limpiamos detalles internos (piso/local) que a veces confunden al geocodificador
  const rawAddress = (place.address || `${place.name}, ${place.municipality}, Atlántico`)
    .replace(/,\s*(Primer|Segundo|Tercer|Cuarto|Quinto)?\s*Piso[^,]*/gi, '')
    .replace(/,\s*Local\s*[a-zA-Z0-9-]+[^,]*/gi, '')
    .trim();

  return `https://maps.google.com/maps?q=${encodeURIComponent(
    rawAddress
  )}&hl=es&z=16&output=embed`;
};

export const PlaceMapModal: React.FC<PlaceMapModalProps> = ({ place, onClose }) => {
  const [isMapLoading, setIsMapLoading] = useState(true);
  const [copiedAddress, setCopiedAddress] = useState(false);

  const embedUrl = useMemo(() => buildEmbedMapUrl(place), [place]);
  const displayAddress = place.address || `${place.municipality}, Atlántico`;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(displayAddress);
      setCopiedAddress(true);
      window.setTimeout(() => setCopiedAddress(false), 2000);
    } catch {
      // Ignorar si no hay soporte de portapapeles
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6 overflow-y-auto overscroll-contain"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Scrim de fondo */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15, ease: 'easeOut' }}
        className="fixed inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel de Mapa Integrado estilo iOS */}
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-map-title"
        initial={{ y: '100%', scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: '100%', scale: 0.98 }}
        transition={iosSpringMomentum}
        className="relative z-10 w-full max-w-md sm:max-w-lg md:max-w-xl bg-[#F2F2F7] rounded-t-[32px] sm:rounded-3xl h-[88%] sm:h-[82%] max-h-full sm:max-h-[min(680px,100%)] flex flex-col overflow-hidden shadow-2xl border-t sm:border border-white/60 will-change-transform transform-gpu"
      >
        {/* Cabecera estilo iOS Navigation Bar */}
        <div className="bg-white/90 backdrop-blur-xl border-b border-black/[0.06] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0 border border-amber-500/20">
              <Navigation className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="modal-map-title"
                className="text-sm sm:text-base font-bold tracking-[-0.02em] text-slate-900 truncate"
              >
                {place.name}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate flex items-center gap-1">
                <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                <span className="truncate">{place.municipality}, Atlántico</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar mapa"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-transform duration-100 ease-out active:scale-90 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 stroke-[2.25]" />
          </button>
        </div>

        {/* Contenedor del Mapa Embebido */}
        <div className="relative flex-1 w-full bg-slate-200 overflow-hidden">
          {isMapLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-100 text-slate-400 pointer-events-none">
              <div className="w-8 h-8 rounded-full border-2 border-amber-500/30 border-t-amber-500 animate-spin" />
              <span className="text-xs font-medium text-slate-500">
                Cargando mapa de ubicación...
              </span>
            </div>
          )}

          <iframe
            title={`Mapa de ${place.name}`}
            src={embedUrl}
            onLoad={() => setIsMapLoading(false)}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>

        {/* Barra inferior con dirección copiable y acceso opcional a GPS externo */}
        <div className="bg-white/95 backdrop-blur-xl border-t border-black/[0.06] px-4 sm:px-5 py-3.5 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={handleCopyAddress}
            className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-left transition-colors active:scale-[0.99] cursor-pointer"
            title="Copiar dirección"
          >
            <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="text-xs font-medium text-slate-700 truncate flex-1">
              {displayAddress}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 shrink-0">
              {copiedAddress ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600">Copiada</span>
                </>
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </span>
          </button>

          <a
            href={place.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition-transform duration-100 ease-out active:scale-95 shrink-0 cursor-pointer"
          >
            <span>Abrir ruta GPS</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </motion.div>
    </div>
  );
};
