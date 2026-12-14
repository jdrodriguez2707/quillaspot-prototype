import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  X,
  Route,
  Share2,
  Check,
  LocateFixed,
} from 'lucide-react';
import { Place } from '../../types/place';
import { iosSpringMomentum } from '../../utils/physics';
import {
  buildGoogleMapsMultiStopUrl,
  buildShareablePlanUrl,
  computeDirectDistanceKm,
  fetchRoadRouteGeometry,
} from '../../utils/routeSharing';

interface PlanRouteMapModalProps {
  plan: Place[];
  onClose: () => void;
}

const createNumberedMarkerIcon = (index: number, isActive: boolean): L.DivIcon => {
  const bg = isActive ? '#f59e0b' : '#0f172a';
  const textColor = isActive ? '#0f172a' : '#ffffff';
  const ring = isActive ? '#0f172a' : '#ffffff';
  const scale = isActive ? 'scale(1.14)' : 'scale(1)';

  return L.divIcon({
    className: 'quillaspot-custom-pin',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18],
    html: `<div style="width:34px;height:34px;border-radius:9999px;background:${bg};color:${textColor};border:2.5px solid ${ring};box-shadow:0 6px 16px rgba(15,23,42,0.32);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;font-variant-numeric:tabular-nums;transform:${scale};transition:transform 150ms ease-out;">${index + 1}</div>`,
  });
};

const createSafePopupNode = (place: Place, index: number): HTMLElement => {
  const container = document.createElement('div');
  container.className = 'p-3 bg-white text-slate-900 flex flex-col gap-1';

  const kicker = document.createElement('div');
  kicker.className = 'text-[10px] font-bold uppercase tracking-wider text-amber-600';
  kicker.textContent = `Parada ${index + 1} · ${place.municipality}`;

  const title = document.createElement('div');
  title.className = 'text-xs font-bold text-slate-900 leading-snug';
  title.textContent = place.name;

  const address = document.createElement('div');
  address.className = 'text-[11px] text-slate-500 leading-snug';
  address.textContent = place.address || `${place.municipality}, Atlántico`;

  const link = document.createElement('a');
  link.href = place.mapsUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className =
    'mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:text-amber-800 underline';
  link.textContent = 'Abrir punto en GPS';

  container.appendChild(kicker);
  container.appendChild(title);
  container.appendChild(address);
  container.appendChild(link);
  return container;
};

export const PlanRouteMapModal: React.FC<PlanRouteMapModalProps> = ({
  plan,
  onClose,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const boundsRef = useRef<L.LatLngBounds | null>(null);

  const [activeStopIndex, setActiveStopIndex] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [routeMeta, setRouteMeta] = useState<{
    distanceKm: number;
    durationMin: number | null;
    isRoadRoute: boolean;
    isLoadingRoute: boolean;
  }>(() => ({
    distanceKm: computeDirectDistanceKm(plan),
    durationMin: null,
    isRoadRoute: false,
    isLoadingRoute: plan.length >= 2,
  }));

  const shareMapUrl = useMemo(
    () => buildShareablePlanUrl(plan, { openMap: true }),
    [plan]
  );

  const googleMapsRouteUrl = useMemo(
    () => buildGoogleMapsMultiStopUrl(plan),
    [plan]
  );

  const whatsappShareUrl = useMemo(() => {
    const stepsText = plan
      .map((place, idx) => `${idx + 1}. ${place.name} (${place.municipality})`)
      .join('\n');

    const message = [
      '¡Hola! 🌴 Armé esta ruta en el mapa de QuillaSpot:',
      '',
      stepsText,
      '',
      `🗺️ Mira el mapa completo con las paradas conectadas aquí:\n${shareMapUrl}`,
    ].join('\n');

    return `https://wa.me/?text=${encodeURIComponent(message)}`;
  }, [plan, shareMapUrl]);

  // Bloqueo de scroll en html/body sin provocar reflow
  useEffect(() => {
    document.documentElement.classList.add('modal-open');
    document.body.classList.add('modal-open');
    return () => {
      if (!document.querySelector('[role="dialog"]')) {
        document.documentElement.classList.remove('modal-open');
        document.body.classList.remove('modal-open');
      }
    };
  }, []);

  // Cierre con Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Inicializar mapa Leaflet, marcadores numerados y línea de ruta (con mejora OSRM)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || plan.length === 0) return;

    const controller = new AbortController();

    const map = L.map(container, {
      zoomControl: false,
      attributionControl: true,
    });
    mapInstanceRef.current = map;

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &amp; OpenStreetMap',
        maxZoom: 18,
      }
    ).addTo(map);

    // Marcadores numerados en el orden del usuario
    const markers: L.Marker[] = plan.map((place, index) => {
      const marker = L.marker([place.coordinates.lat, place.coordinates.lng], {
        icon: createNumberedMarkerIcon(index, index === 0),
        zIndexOffset: index === 0 ? 500 : 100 + index,
      }).addTo(map);

      marker.bindPopup(createSafePopupNode(place, index), {
        closeButton: false,
        offset: L.point(0, -4),
      });

      marker.on('click', () => {
        setActiveStopIndex(index);
      });

      return marker;
    });
    markersRef.current = markers;

    // Capa de polilínea de ruta (arranca conectando los puntos de inmediato y se actualiza con la ruta vial si OSRM responde)
    const directPoints: Array<[number, number]> = plan.map((p) => [
      p.coordinates.lat,
      p.coordinates.lng,
    ]);

    const routeGroup = L.layerGroup().addTo(map);

    const drawPolyline = (
      points: Array<[number, number]>,
      isRoadRoute: boolean
    ) => {
      routeGroup.clearLayers();
      if (points.length < 2) return;

      L.polyline(points, {
        color: '#0f172a',
        weight: isRoadRoute ? 7 : 5,
        opacity: 0.22,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(routeGroup);

      L.polyline(points, {
        color: '#f59e0b',
        weight: isRoadRoute ? 4.5 : 3.5,
        opacity: 0.96,
        dashArray: isRoadRoute ? undefined : '7 7',
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(routeGroup);
    };

    if (directPoints.length >= 2) {
      drawPolyline(directPoints, false);
    }

    const bounds = L.latLngBounds(directPoints);
    boundsRef.current = bounds;

    if (directPoints.length === 1) {
      map.setView(directPoints[0], 15);
    } else {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }

    // Asegurar cálculo correcto de tamaño tras la transición de entrada del modal
    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize();
      if (directPoints.length > 1) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
      }
    }, 240);

    // Intentar trazar la ruta vial real con OSRM (gratuito, sin API key)
    if (plan.length >= 2) {
      setRouteMeta({
        distanceKm: computeDirectDistanceKm(plan),
        durationMin: null,
        isRoadRoute: false,
        isLoadingRoute: true,
      });

      void fetchRoadRouteGeometry(plan, controller.signal).then((result) => {
        if (controller.signal.aborted) return;

        if (result.isRoadRoute && result.points.length >= 2) {
          drawPolyline(result.points, true);
          const roadBounds = L.latLngBounds(result.points);
          boundsRef.current = roadBounds;
          map.fitBounds(roadBounds, { padding: [44, 44], maxZoom: 15 });
        }

        setRouteMeta({
          distanceKm: result.distanceKm,
          durationMin: result.durationMin,
          isRoadRoute: result.isRoadRoute,
          isLoadingRoute: false,
        });
      });
    }

    return () => {
      controller.abort();
      window.clearTimeout(invalidateTimer);
      markersRef.current = [];
      boundsRef.current = null;
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [plan]);

  // Actualizar estado visual del pin activo cuando cambia activeStopIndex
  useEffect(() => {
    markersRef.current.forEach((marker, idx) => {
      const isActive = idx === activeStopIndex;
      marker.setIcon(createNumberedMarkerIcon(idx, isActive));
      marker.setZIndexOffset(isActive ? 500 : 100 + idx);
    });
  }, [activeStopIndex]);

  const handleFocusStop = (index: number) => {
    setActiveStopIndex(index);
    const map = mapInstanceRef.current;
    const place = plan[index];
    const marker = markersRef.current[index];
    if (!map || !place) return;

    map.flyTo(
      [place.coordinates.lat, place.coordinates.lng],
      Math.max(map.getZoom(), 14),
      { duration: 0.45 }
    );
    if (marker) {
      marker.openPopup();
    }
  };

  const handleRecenterRoute = () => {
    const map = mapInstanceRef.current;
    const bounds = boundsRef.current;
    if (!map) return;

    markersRef.current.forEach((marker) => marker.closePopup());
    if (plan.length === 1) {
      map.flyTo([plan[0].coordinates.lat, plan[0].coordinates.lng], 15, {
        duration: 0.4,
      });
      return;
    }
    if (bounds) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15, animate: true });
    }
  };

  const handleShareRoute = async () => {
    const stopsSummary = plan
      .map((place, idx) => `${idx + 1}. ${place.name}`)
      .join(' → ');

    const shareData = {
      title: 'Mi ruta en QuillaSpot',
      text: `Mira este plan en Barranquilla y el Atlántico: ${stopsSummary}`,
      url: shareMapUrl,
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // Si se cancela o falla, intentar copiar al portapapeles
      }
    }

    try {
      await navigator.clipboard.writeText(shareMapUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Sin soporte de portapapeles
    }
  };

  const stopCountLabel = plan.length === 1 ? '1 parada' : `${plan.length} paradas`;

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

      {/* Panel de Mapa de Ruta estilo iOS */}
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-route-map-title"
        initial={{ y: '100%', scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: '100%', scale: 0.98 }}
        transition={iosSpringMomentum}
        className="relative z-10 w-full max-w-md sm:max-w-2xl md:max-w-3xl bg-[#F2F2F7] rounded-t-[32px] sm:rounded-3xl h-[92%] sm:h-[88%] max-h-full sm:max-h-[min(760px,100%)] flex flex-col overflow-hidden shadow-2xl border-t sm:border border-white/60 will-change-transform transform-gpu"
      >
        {/* Cabecera estilo iOS Navigation Bar */}
        <div className="bg-white/95 backdrop-blur-xl border-b border-black/[0.06] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0 border border-amber-500/20">
              <Route className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="modal-route-map-title"
                className="text-sm sm:text-base font-bold tracking-[-0.02em] text-slate-900 truncate"
              >
                Mapa de tu ruta
              </h3>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 truncate tabular-nums">
                <span>{stopCountLabel}</span>
                {plan.length >= 2 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{routeMeta.distanceKm} km</span>
                  </>
                )}
                {routeMeta.durationMin !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>~{routeMeta.durationMin} min en carro</span>
                  </>
                )}
                {routeMeta.isLoadingRoute && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-600 font-medium">
                      Trazando calles...
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRecenterRoute}
              aria-label="Centrar toda la ruta en el mapa"
              title="Centrar ruta completa"
              className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-transform duration-100 ease-out active:scale-90 cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar mapa de ruta"
              className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-transform duration-100 ease-out active:scale-90 cursor-pointer"
            >
              <X className="w-4 h-4 stroke-[2.25]" />
            </button>
          </div>
        </div>

        {/* Lienzo interactivo de Leaflet */}
        <div className="relative flex-auto min-h-0 w-full bg-slate-200">
          <div
            ref={mapContainerRef}
            className="w-full h-full quillaspot-leaflet-map"
          />
        </div>

        {/* Selector horizontal de paradas para saltar rápido al punto en el mapa */}
        <div className="bg-white/95 backdrop-blur-xl border-t border-black/[0.06] px-3 sm:px-4 pt-2.5 pb-1 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1.5">
            {plan.map((place, index) => {
              const isSelected = index === activeStopIndex;
              return (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => handleFocusStop(index)}
                  className={`shrink-0 min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all duration-100 ease-out active:scale-95 cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-black/[0.06]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className="max-w-[140px] truncate">{place.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Barra inferior de acciones para compartir mapa o iniciar GPS */}
        <div className="bg-white border-t border-black/[0.06] px-3.5 sm:px-5 py-3 shrink-0 grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleShareRoute}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold shadow-sm transition-transform duration-100 ease-out active:scale-95 cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">¡Enlace copiado!</span>
              </>
            ) : (
              <>
                <Share2 className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate">Compartir mapa</span>
              </>
            )}
          </button>

          <a
            href={whatsappShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white text-xs sm:text-sm font-semibold shadow-sm shadow-[#25D366]/20 transition-transform duration-100 ease-out active:scale-95 cursor-pointer"
          >
            <img
              src="/assets/aistudio/image_634e68c4.png"
              alt=""
              className="w-[18px] h-[18px] sm:w-5 sm:h-5 object-contain shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">WhatsApp</span>
          </a>

          <a
            href={googleMapsRouteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="col-span-2 sm:col-span-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold transition-transform duration-100 ease-out active:scale-95 cursor-pointer"
          >
            <img
              src="/assets/aistudio/google-maps-black-icon_02965229.png"
              alt=""
              className="w-[18px] h-[18px] sm:w-5 sm:h-5 object-contain shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">Navegar en Maps</span>
          </a>
        </div>
      </motion.div>
    </div>
  );
};
