import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, RotateCcw, Sparkles } from 'lucide-react';
import rawPlaces from './data/places.json';
import {
  AppTabId,
  MoodFilterOption,
  Place,
  PlaceCategory,
  PlanMoveDirection,
  PlanToastState,
} from './types/place';
import { Header } from './components/layout/Header';
import { HeroBanner } from './components/layout/HeroBanner';
import { CategoryFilter } from './components/filters/CategoryFilter';
import { MoodFilter } from './components/filters/MoodFilter';
import { SearchBar } from './components/filters/SearchBar';
import { PlaceList } from './components/places/PlaceList';
import { FeaturedCarousel } from './components/places/FeaturedCarousel';
import { PlaceDetailModal } from './components/detail/PlaceDetailModal';
import { PlanBar } from './components/plan/PlanBar';
import { PlanView } from './components/plan/PlanView';
import { QuillaBotModal } from './components/bot/QuillaBotModal';
import { MobileExperienceModal } from './components/layout/MobileExperienceModal';
import { Footer } from './components/layout/Footer';
import { BottomTabBar } from './components/layout/BottomTabBar';
import { normalizeText } from './utils/text';
import { getPlaceSearchScore, tokenizeSearchQuery } from './utils/search';
import { iosSpringSnappy } from './utils/physics';

const CATEGORIES: PlaceCategory[] = [
  'Gastronomía',
  'Playas y Brisa',
  'Ecoturismo',
  'Cultura y Tradición',
  'Nocturno y Tragos',
];

const MOODS: MoodFilterOption[] = [
  'En Pareja',
  'Con Amigos',
  'En Familia',
  'Plan Barato',
  'Al Aire Libre',
];

const MAX_PLAN_PLACES = 4;
const PLAN_STORAGE_KEY = 'quillaspot_plan_ids';

const parsePlanFromSearch = (
  search: string,
  catalog: Place[]
): Place[] | null => {
  try {
    const params = new URLSearchParams(search);
    const rawPlan = params.get('plan');
    if (!rawPlan) return null;

    const uniqueIds = Array.from(
      new Set(
        rawPlan
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );

    const matched = uniqueIds
      .map((id) => catalog.find((place) => place.id === id))
      .filter((place): place is Place => Boolean(place))
      .slice(0, MAX_PLAN_PLACES);

    return matched.length > 0 ? matched : null;
  } catch {
    return null;
  }
};

const loadInitialPlan = (catalog: Place[]): Place[] => {
  if (typeof window === 'undefined') return [];

  const sharedPlan = parsePlanFromSearch(window.location.search, catalog);
  if (sharedPlan) {
    return sharedPlan;
  }

  try {
    const raw = window.localStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const uniqueIds = Array.from(
      new Set(parsed.filter((item): item is string => typeof item === 'string'))
    );

    return uniqueIds
      .map((id) => catalog.find((place) => place.id === id))
      .filter((place): place is Place => Boolean(place))
      .slice(0, MAX_PLAN_PLACES);
  } catch {
    return [];
  }
};

const getInitialSharedRouteState = (catalog: Place[]) => {
  if (typeof window === 'undefined') {
    return { hasSharedPlan: false, shouldOpenMap: false };
  }
  const params = new URLSearchParams(window.location.search);
  const sharedPlan = parsePlanFromSearch(window.location.search, catalog);
  return {
    hasSharedPlan: Boolean(sharedPlan),
    shouldOpenMap: Boolean(sharedPlan) && params.get('map') === '1',
  };
};

export default function App() {
  const [places] = useState<Place[]>(rawPlaces as Place[]);
  const initialSharedRoute = useMemo(
    () => getInitialSharedRouteState(rawPlaces as Place[]),
    []
  );
  const [selectedCategory, setSelectedCategory] = useState<PlaceCategory>('Todos');
  const [selectedMood, setSelectedMood] = useState<MoodFilterOption>('Todos los planes');
  const [searchTerm, setSearchTerm] = useState<string>('');
  
  // Estado para la sección de contenido activa (Home vs Tu plan)
  const [contentTab, setContentTab] = useState<'home' | 'plan'>(() =>
    initialSharedRoute.hasSharedPlan ? 'plan' : 'home'
  );
  // Estado para la pestaña seleccionada en el BottomTabBar (Home, Tu plan, QuillaBot)
  const [activeTab, setActiveTab] = useState<AppTabId>(() =>
    initialSharedRoute.hasSharedPlan ? 'plan' : 'home'
  );

  // Estado para el Fluid Bottom Sheet de Detalle
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  // Estado para el modal de experiencia móvil en desktop
  const [isQrModalOpen, setIsQrModalOpen] = useState<boolean>(false);

  // Estado Fase 2: Armar Plan (hasta 4 lugares, persistido en localStorage y compartible vía ?plan=)
  const [plan, setPlan] = useState<Place[]>(() => loadInitialPlan(rawPlaces as Place[]));
  const [isRouteMapOpen, setIsRouteMapOpen] = useState<boolean>(
    () => initialSharedRoute.shouldOpenMap
  );
  const [planBarLastUpdatedAt, setPlanBarLastUpdatedAt] = useState<number | null>(null);
  const [planToast, setPlanToast] = useState<PlanToastState | null>(null);
  // Estado Fase 3: QuillaBot (Asistente IA)
  const [isQuillaBotOpen, setIsQuillaBotOpen] = useState<boolean>(false);

  // Conteo dinámico de planes por categoría
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      Todos: places.length,
    };
    places.forEach((p) => {
      counts[p.category] = (counts[p.category] || 0) + 1;
    });
    return counts;
  }, [places]);

  // Orden rotativo equitativo por sesión:
  // 1. Lugares suscritos (isFeatured: true) tienen prioridad máxima y rotan equitativamente en cada sesión.
  // 2. Lugares no suscritos (isFeatured: false) aparecen después en orden aleatorio en cada sesión.
  const sessionOrderMap = useMemo(() => {
    const featured = (rawPlaces as Place[]).filter((p) => p.isFeatured);
    const nonFeatured = (rawPlaces as Place[]).filter((p) => !p.isFeatured);

    // Algoritmo Fisher-Yates para barajado imparcial por apertura de app
    const shuffleArray = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const shuffledFeatured = shuffleArray(featured);
    const shuffledNonFeatured = shuffleArray(nonFeatured);

    const map: Record<string, number> = {};
    [...shuffledFeatured, ...shuffledNonFeatured].forEach((place, index) => {
      map[place.id] = index;
    });

    return map;
  }, []);

  // Top destacados para el carrusel horizontal (máximo 10, con rotación equitativa entre suscritos)
  const featuredPlaces = useMemo(() => {
    return places
      .filter((place) => place.isFeatured)
      // Orden por calificación comentado temporalmente por modelo de negocio:
      // .sort((a, b) => b.rating - a.rating)
      .sort(
        (a, b) =>
          (sessionOrderMap[a.id] ?? 0) - (sessionOrderMap[b.id] ?? 0)
      )
      .slice(0, 10);
  }, [places, sessionOrderMap]);

  // Filtrado resiliente con normalización de acentos y campos completos
  const filteredAndSortedPlaces = useMemo(() => {
    let result = [...places];

    // 1. Filtrar por categoría seleccionada en los botones
    if (selectedCategory !== 'Todos') {
      result = result.filter(
        (p) => normalizeText(p.category) === normalizeText(selectedCategory)
      );
    }

    // 2. Filtrar por Mood (ocasión y ambiente)
    if (selectedMood !== 'Todos los planes') {
      result = result.filter((p) => p.moods.includes(selectedMood));
    }

    // 3. Búsqueda robusta multi-palabra (#tags, moods, barrio/dirección, sinónimos y relevancia)
    const searchTokens = tokenizeSearchQuery(searchTerm);
    if (searchTokens.length > 0) {
      const scored = result
        .map((place) => ({
          place,
          score: getPlaceSearchScore(place, searchTerm),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => {
          // Prioridad 1: Lugares suscritos (isFeatured: true) siempre primero en coincidencias
          if (a.place.isFeatured && !b.place.isFeatured) return -1;
          if (!a.place.isFeatured && b.place.isFeatured) return 1;

          // Prioridad 2: Mayor relevancia en score de búsqueda
          if (b.score !== a.score) return b.score - a.score;

          // Desempate por orden rotativo de la sesión (calificación comentada por modelo de negocio):
          // return b.place.rating - a.place.rating;
          return (
            (sessionOrderMap[a.place.id] ?? 0) -
            (sessionOrderMap[b.place.id] ?? 0)
          );
        });

      return scored.map((entry) => entry.place);
    }

    // 4. Regla estricta de negocio sin búsqueda activa:
    // Suscritos (isFeatured: true) primero en orden rotativo, luego no suscritos en orden aleatorio
    return result.sort((a, b) => {
      if (a.isFeatured && !b.isFeatured) return -1;
      if (!a.isFeatured && b.isFeatured) return 1;
      // Calificación comentada por modelo de negocio:
      // return b.rating - a.rating;
      return (sessionOrderMap[a.id] ?? 0) - (sessionOrderMap[b.id] ?? 0);
    });
  }, [places, selectedCategory, selectedMood, searchTerm, sessionOrderMap]);

  // Detección de deep-link ?place=ID, ?plan=ID1,ID2 y ?map=1 al cargar o navegar con historial (popstate)
  useEffect(() => {
    const syncStateFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const placeId = params.get('place');
      if (placeId) {
        const found = places.find((p) => p.id === placeId);
        if (found) {
          setSelectedPlace(found);
        }
      } else {
        setSelectedPlace(null);
      }

      const sharedPlan = parsePlanFromSearch(window.location.search, places);
      if (sharedPlan) {
        setPlan(sharedPlan);
        setContentTab('plan');
        setActiveTab('plan');
        setIsRouteMapOpen(params.get('map') === '1');
      } else {
        setIsRouteMapOpen(false);
      }
    };

    syncStateFromUrl();
    window.addEventListener('popstate', syncStateFromUrl);
    return () => window.removeEventListener('popstate', syncStateFromUrl);
  }, [places]);

  const handleResetFilters = () => {
    setSelectedCategory('Todos');
    setSelectedMood('Todos los planes');
    setSearchTerm('');
  };

  const handleSelectPlace = (place: Place) => {
    setSelectedPlace(place);
    const url = new URL(window.location.href);
    url.searchParams.set('place', place.id);
    window.history.pushState({ placeId: place.id }, '', url.toString());
  };

  const handleCloseModal = () => {
    setSelectedPlace(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('place')) {
      url.searchParams.delete('place');
      window.history.pushState({}, '', url.toString());
    }
  };

  // Sincronización del itinerario con localStorage y URL compartible si ?plan= está activo
  useEffect(() => {
    try {
      const ids = plan.map((place) => place.id);
      window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(ids));

      const url = new URL(window.location.href);
      if (url.searchParams.has('plan')) {
        if (ids.length > 0) {
          url.searchParams.set('plan', ids.join(','));
        } else {
          url.searchParams.delete('plan');
          url.searchParams.delete('map');
        }
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [plan]);

  // Ocultar automáticamente el toast flotante de límite
  useEffect(() => {
    if (!planToast) return;
    const timer = window.setTimeout(() => {
      setPlanToast(null);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [planToast]);

  const isPlaceInPlan = useCallback(
    (placeId: string): boolean => plan.some((item) => item.id === placeId),
    [plan]
  );

  const togglePlaceInPlan = useCallback(
    (place: Place) => {
      const exists = plan.some((item) => item.id === place.id);
      if (exists) {
        const next = plan.filter((item) => item.id !== place.id);
        setPlan(next);
        if (next.length > 0) {
          setPlanBarLastUpdatedAt(Date.now());
        } else {
          setPlanBarLastUpdatedAt(null);
        }
        return;
      }

      if (plan.length >= MAX_PLAN_PLACES) {
        setPlanToast({
          id: Date.now(),
          message: `Máximo ${MAX_PLAN_PLACES} lugares por plan`,
        });
        return;
      }

      setPlan((prev) => [...prev, place]);
      setPlanBarLastUpdatedAt(Date.now());
    },
    [plan]
  );

  const removePlaceFromPlan = useCallback((placeId: string) => {
    setPlan((prev) => {
      const next = prev.filter((item) => item.id !== placeId);
      if (next.length > 0) {
        setPlanBarLastUpdatedAt(Date.now());
      } else {
        setPlanBarLastUpdatedAt(null);
      }
      return next;
    });
  }, []);

  const movePlaceInPlan = useCallback(
    (index: number, direction: PlanMoveDirection) => {
      setPlan((prev) => {
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (
          index < 0 ||
          index >= prev.length ||
          targetIndex < 0 ||
          targetIndex >= prev.length
        ) {
          return prev;
        }
        const next = [...prev];
        const [movedItem] = next.splice(index, 1);
        next.splice(targetIndex, 0, movedItem);
        return next;
      });
    },
    []
  );

  const clearPlan = useCallback(() => {
    setPlan([]);
    setIsRouteMapOpen(false);
    setPlanBarLastUpdatedAt(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('plan') || url.searchParams.has('map')) {
      url.searchParams.delete('plan');
      url.searchParams.delete('map');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const handleOpenRouteMap = useCallback(() => {
    if (plan.length === 0) return;
    setIsRouteMapOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.set('plan', plan.map((p) => p.id).join(','));
    url.searchParams.set('map', '1');
    window.history.pushState({ routeMap: true }, '', url.toString());
  }, [plan]);

  const handleCloseRouteMap = useCallback(() => {
    setIsRouteMapOpen(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has('map')) {
      url.searchParams.delete('map');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const handleOpenPlanFromDetail = useCallback(() => {
    setSelectedPlace(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('place')) {
      url.searchParams.delete('place');
      window.history.pushState({}, '', url.toString());
    }
    setContentTab('plan');
    setActiveTab('plan');
  }, []);

  const handleSelectPlaceFromBot = useCallback((place: Place) => {
    setIsQuillaBotOpen(false);
    setActiveTab(contentTab);
    setSelectedPlace(place);
    const url = new URL(window.location.href);
    url.searchParams.set('place', place.id);
    window.history.pushState({ placeId: place.id }, '', url.toString());
  }, [contentTab]);

  const handleSelectTagFromDetail = useCallback((tag: string) => {
    setSelectedPlace(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('place')) {
      url.searchParams.delete('place');
      window.history.pushState({}, '', url.toString());
    }
    setSelectedCategory('Todos');
    setSelectedMood('Todos los planes');
    setSearchTerm(`#${tag}`);
    setContentTab('home');
    setActiveTab('home');
  }, []);

  const handleResetCategoryAndMood = useCallback(() => {
    setSelectedCategory('Todos');
    setSelectedMood('Todos los planes');
  }, []);

  const handleTabChange = useCallback((tabId: AppTabId) => {
    setActiveTab(tabId);
    if (tabId === 'quillabot') {
      setIsQuillaBotOpen(true);
      return;
    }
    setContentTab(tabId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const hasCategoryOrMoodFilter =
    selectedCategory !== 'Todos' || selectedMood !== 'Todos los planes';

  const hasActiveFilters =
    hasCategoryOrMoodFilter ||
    searchTerm.trim() !== '';

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-slate-900 flex flex-col font-sans antialiased selection:bg-amber-200">
      {/* Header fijo estilo iOS Navigation Bar translúcido, siempre visible */}
      <Header onOpenQrModal={() => setIsQrModalOpen(true)} />
      <div className="h-16 sm:h-[68px] shrink-0" aria-hidden="true" />

      {/* Toast flotante estilo iOS cuando se alcanza el límite de 4 lugares */}
      <AnimatePresence>
        {planToast && (
          <div className="fixed top-[74px] sm:top-[78px] inset-x-0 z-[70] flex justify-center px-4 pointer-events-none">
            <motion.div
              key={planToast.id}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: -16, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.94 }}
              transition={iosSpringSnappy}
              className="pointer-events-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900/90 backdrop-blur-xl text-white text-xs sm:text-sm font-semibold shadow-xl border border-white/10"
            >
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{planToast.message}</span>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Contenido según la pestaña activa: Home vs Tu Plan */}
      {contentTab === 'home' ? (
        <main
          className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-4 sm:gap-6 transition-[padding] duration-200 ${
            plan.length > 0 ? 'pb-28' : 'pb-10'
          }`}
        >
          <HeroBanner totalPlaces={places.length} />

          {/* Carrusel horizontal fluido de lugares destacados */}
          <FeaturedCarousel
            places={featuredPlaces}
            isPlaceInPlan={isPlaceInPlan}
            onTogglePlan={togglePlaceInPlan}
            onSelectPlace={handleSelectPlace}
          />

          {/* Barra de controles: Búsqueda, Categorías y Filtro por Mood */}
          <div className="flex flex-col gap-2.5 bg-white/50 backdrop-blur-md p-2.5 sm:p-3 rounded-2xl sm:rounded-3xl border border-black/[0.04] shadow-2xs">
            {/* Fila 1: Barra de búsqueda */}
            <div className="w-full">
              <SearchBar
                searchTerm={searchTerm}
                onSearchChange={setSearchTerm}
                onClear={() => setSearchTerm('')}
              />
            </div>

            {/* Fila 2: Filtros de Categoría (Gastronomía, Ecoturismo, Cultura y Ocio) */}
            <div className="border-t border-black/[0.05] pt-2.5 w-full">
              <CategoryFilter
                categories={CATEGORIES}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                categoryCounts={categoryCounts}
              />
            </div>

            {/* Fila 3: Filtro por Mood (Ocasión y Ambiente) */}
            <div className="border-t border-black/[0.05] pt-2.5 w-full">
              <MoodFilter
                moods={MOODS}
                selectedMood={selectedMood}
                onSelectMood={setSelectedMood}
              />
            </div>

            {/* Activador Fase 3: QuillaBot + Opción para restablecer categoría y mood */}
            <div className="pt-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              {/*
              <button
                type="button"
                onClick={() => setIsQuillaBotOpen(true)}
                className="bg-slate-900 hover:bg-slate-800 text-white rounded-full px-4 py-2 text-xs sm:text-sm font-medium shadow-md inline-flex items-center justify-center gap-2 active:scale-95 transition-transform duration-100 ease-out cursor-pointer self-center sm:self-auto"
              >
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span>¿No sabes qué hacer? Pregúntale a QuillaBot</span>
              </button>
              */}

              {hasCategoryOrMoodFilter && (
                <button
                  type="button"
                  onClick={handleResetCategoryAndMood}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-black/[0.05] active:scale-95 transition-all duration-100 ease-out cursor-pointer self-center sm:self-auto"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>Restablecer filtros</span>
                </button>
              )}
            </div>
          </div>

          {/* Catálogo ordenado y filtrado */}
          <PlaceList
            places={filteredAndSortedPlaces}
            selectedCategory={selectedCategory}
            selectedMood={selectedMood}
            isPlaceInPlan={isPlaceInPlan}
            onTogglePlan={togglePlaceInPlan}
            onSelectPlace={handleSelectPlace}
            onResetFilters={handleResetFilters}
            hasActiveFilters={hasActiveFilters}
          />
        </main>
      ) : (
        <PlanView
          plan={plan}
          onMovePlace={movePlaceInPlan}
          onRemovePlace={removePlaceFromPlan}
          onClearPlan={clearPlan}
          onNavigateHome={() => {
            setContentTab('home');
            setActiveTab('home');
          }}
          isRouteMapOpen={isRouteMapOpen}
          onOpenRouteMap={handleOpenRouteMap}
          onCloseRouteMap={handleCloseRouteMap}
        />
      )}

      {/* Píldora Flotante Inferior de Resumen del Plan (Auto-ocultable a los 5s tras agregar o quitar) */}
      <PlanBar
        plan={plan}
        lastUpdatedAt={planBarLastUpdatedAt}
        onNavigatePlan={() => {
          setIsQuillaBotOpen(false);
          setSelectedPlace(null);
          setContentTab('plan');
          setActiveTab('plan');
        }}
      />

      {/* Apple Fluid Bottom Sheet de Detalle con AnimatePresence para salida animada */}
      <AnimatePresence>
        {selectedPlace && (
          <PlaceDetailModal
            place={selectedPlace}
            isInPlan={isPlaceInPlan(selectedPlace.id)}
            planCount={plan.length}
            onTogglePlan={togglePlaceInPlan}
            onOpenPlan={handleOpenPlanFromDetail}
            onSelectTag={handleSelectTagFromDetail}
            onClose={handleCloseModal}
          />
        )}
      </AnimatePresence>

      {/* Modal QuillaBot (Asistente Inteligente con Groq) */}
      <AnimatePresence>
        {isQuillaBotOpen && (
          <QuillaBotModal
            catalog={places}
            isPlaceInPlan={isPlaceInPlan}
            onTogglePlan={togglePlaceInPlan}
            onSelectPlace={handleSelectPlaceFromBot}
            onClose={() => {
              setIsQuillaBotOpen(false);
              setActiveTab(contentTab);
            }}
          />
        )}
      </AnimatePresence>

      {/* Footer */}
      <Footer />

      {/* Menú inferior estilo iOS */}
      <BottomTabBar
        activeTab={activeTab}
        onChangeTab={handleTabChange}
      />

      {/* Modal QR de experiencia móvil en desktop montado a nivel raíz */}
      <MobileExperienceModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        targetUrl="https://quillaspot-prototype.vercel.app/"
      />
    </div>
  );
}
