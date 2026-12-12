import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { motion, useMotionValue, useReducedMotion, type PanInfo } from "motion/react";
import { ChevronLeft, ChevronRight, ExternalLink, Github, Pause, Play } from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "./ui/utils";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import { useLanguage } from "../contexts/LanguageContext";
import type { Project } from "../constants/projects";

const AUTOPLAY_MS = 6000;
const SWIPE_THRESHOLD = 50;
const CARD_BODY_HEIGHT = 278; // padding, title, 2-line description, up to 2 rows of tags, buttons, border
const IMAGE_ASPECT = 2.15;
const SLIDE_TRANSITION = { duration: 0.9, ease: [0.45, 0.05, 0.2, 1] } as const;

// The site's neon project colors, mapped onto NeoMatrix's palette for the tags.
const TAG_STYLES: Record<string, string> = {
  "var(--neon-pink)": "text-nm-primary-200 border-nm-primary-500/55 bg-nm-primary-500/12",
  "var(--neon-cyan)": "text-nm-info-500 border-nm-info-500/40 bg-nm-info-500/8",
  "var(--neon-green)": "text-nm-success-500 border-nm-success-500/40 bg-nm-success-500/8",
};

type Slot = "center" | "left" | "right" | "hidden";

function getLayout(stageWidth: number) {
  if (stageWidth < 560) {
    // Phones: only the middle card is visible; neighbours slide in from the sides.
    const cardWidth = Math.min(stageWidth, 440);
    return { cardWidth, offset: cardWidth * 0.6, sideScale: 0.9, showSides: false, maxTags: 3 };
  }
  const cardWidth = Math.min(520, Math.round(stageWidth * 0.5));
  const sideScale = 0.8;
  // Push the side cards out until their outer edge meets the edge of the stage.
  const offset = Math.round((stageWidth - cardWidth * sideScale) / 2);
  return { cardWidth, offset, sideScale, showSides: true, maxTags: cardWidth >= 420 ? 4 : 3 };
}

function getSlot(index: number, active: number, count: number): Slot {
  const rel = (index - active + count) % count;
  if (rel === 0) return "center";
  if (rel === 1) return "right";
  if (rel === count - 1) return "left";
  return "hidden";
}

function ArrowButton({ label, onClick, className, children }: { label: string; onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "size-14 shrink-0 cursor-pointer items-center justify-center rounded-full border border-nm-neutral-800 bg-nm-surface/60 text-nm-neutral-100 transition-[border-color,box-shadow] duration-300 hover:border-nm-primary-500 hover:shadow-[0_0_24px_rgb(138_0_255/0.35)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-nm-info-500",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function ProjectCarousel({ projects }: { projects: Project[] }) {
  const { t, language } = useLanguage();
  const reduceMotion = useReducedMotion();
  const count = projects.length;

  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(() => reduceMotion === true);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [stageWidth, setStageWidth] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const progress = useMotionValue(0);

  // Respect "reduce motion": no autoplay unless the visitor presses play.
  useEffect(() => {
    if (reduceMotion) setPaused(true);
  }, [reduceMotion]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    setStageWidth(stage.clientWidth);
    const observer = new ResizeObserver(([entry]) => setStageWidth(entry.contentRect.width));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const goTo = useCallback(
    (index: number) => {
      progress.set(0);
      setActive(((index % count) + count) % count);
    },
    [count, progress],
  );
  const next = useCallback(() => goTo(active + 1), [goTo, active]);
  const prev = useCallback(() => goTo(active - 1), [goTo, active]);

  const isPlaying = count > 1 && !paused && !hovered && !keyboardFocus;

  // Fill the active progress bar and advance when it is full. Runs outside React state,
  // so the bar animates without re-rendering the carousel every frame.
  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      // Cap the step so returning to a background tab doesn't skip a slide.
      const elapsed = Math.min(now - last, 100);
      last = now;
      const value = progress.get() + elapsed / AUTOPLAY_MS;
      if (value >= 1) {
        progress.set(0);
        setActive((current) => (current + 1) % count);
      } else {
        progress.set(value);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, count, progress]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      prev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      next();
    }
  };

  // Pause for keyboard users only; a mouse click also moves focus but shouldn't stop autoplay.
  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target.matches(":focus-visible")) setKeyboardFocus(true);
  };
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setKeyboardFocus(false);
  };

  // Touch taps fire pointerenter without a matching leave, so only a mouse pauses on hover.
  const handlePointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") setHovered(true);
  };
  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") setHovered(false);
  };

  const handlePanEnd = (_event: PointerEvent, info: PanInfo) => {
    if (info.offset.x <= -SWIPE_THRESHOLD) next();
    else if (info.offset.x >= SWIPE_THRESHOLD) prev();
  };

  if (count === 0) return null;

  const layout = getLayout(stageWidth);
  const cardHeight = Math.round(layout.cardWidth / IMAGE_ASPECT + CARD_BODY_HEIGHT);
  const transition = reduceMotion ? { duration: 0 } : SLIDE_TRANSITION;

  const slotStyles: Record<Slot, { x: number; scale: number; opacity: number; dim: number; z: number }> = {
    center: { x: 0, scale: 1, opacity: 1, dim: 0, z: 3 },
    left: { x: -layout.offset, scale: layout.sideScale, opacity: layout.showSides ? 1 : 0, dim: 0.5, z: 2 },
    right: { x: layout.offset, scale: layout.sideScale, opacity: layout.showSides ? 1 : 0, dim: 0.5, z: 2 },
    hidden: { x: 0, scale: 0.6, opacity: 0, dim: 0.6, z: 1 },
  };

  const pauseLabel = paused ? t("projects.carousel.play") : t("projects.carousel.pause");

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={t("projects.carousel.label")}
      className="font-montserrat"
      onKeyDown={handleKeyDown}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <div className="flex items-center gap-6">
        <ArrowButton label={t("projects.carousel.previous")} onClick={prev} className="hidden lg:flex">
          <ChevronLeft className="size-6" />
        </ArrowButton>

        <motion.div
          ref={stageRef}
          onPanEnd={handlePanEnd}
          aria-live={isPlaying ? "off" : "polite"}
          className="relative min-w-0 flex-1 touch-pan-y"
          style={{ height: stageWidth > 0 ? cardHeight + 56 : undefined }}
        >
          {stageWidth > 0 &&
            projects.map((project, index) => {
              const slot = getSlot(index, active, count);
              const style = slotStyles[slot];
              const isCenter = slot === "center";
              const isClickableSide = layout.showSides && (slot === "left" || slot === "right");
              const visibleTags = project.tags.slice(0, layout.maxTags);
              const hiddenTagCount = project.tags.length - visibleTags.length;
              const hasDemo = Boolean(project.demo_url) && project.demo_url !== "#";

              return (
                <motion.div
                  key={project.title}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${index + 1} ${t("projects.carousel.of")} ${count}`}
                  aria-hidden={isCenter || isClickableSide ? undefined : true}
                  initial={false}
                  animate={{ x: style.x, scale: style.scale, opacity: style.opacity }}
                  transition={transition}
                  style={{ width: layout.cardWidth, height: cardHeight, marginLeft: -layout.cardWidth / 2, zIndex: style.z }}
                  className={cn(
                    "absolute top-7 left-1/2 overflow-hidden rounded-2xl border bg-nm-surface transition-[border-color,box-shadow] duration-900 ease-nm motion-reduce:transition-none",
                    isCenter ? "border-nm-primary-500 shadow-nm-glow" : "border-nm-neutral-900 shadow-nm-card",
                    !isCenter && !isClickableSide && "pointer-events-none",
                  )}
                >
                  <div inert={!isCenter} className="flex h-full flex-col">
                    <ImageWithFallback
                      src={project.image}
                      alt={project.title}
                      draggable={false}
                      className="block aspect-[2.15/1] w-full bg-nm-surface object-cover"
                    />
                    <div className="flex flex-1 flex-col gap-4 p-6">
                      <div className="flex flex-col gap-2">
                        <h3 className="truncate text-2xl leading-8 font-semibold text-nm-neutral-100">{project.title}</h3>
                        <p className="line-clamp-2 min-h-12 text-base leading-6 text-nm-neutral-400">
                          {language === "en" ? project.description.en : project.description.pt}
                        </p>
                      </div>
                      <div className="flex max-h-16 flex-wrap gap-2 overflow-hidden">
                        {visibleTags.map((tag) => (
                          <span
                            key={tag}
                            className={cn(
                              "rounded-full border px-3 py-0.5 text-sm leading-5 font-medium",
                              TAG_STYLES[project.color] ?? TAG_STYLES["var(--neon-cyan)"],
                            )}
                          >
                            {tag}
                          </span>
                        ))}
                        {hiddenTagCount > 0 && (
                          <span className="rounded-full border border-nm-neutral-800 px-3 py-0.5 text-sm leading-5 font-medium text-nm-neutral-400">
                            +{hiddenTagCount}
                          </span>
                        )}
                      </div>
                      <div className="mt-auto flex gap-3">
                        {hasDemo && (
                          <Button
                            asChild
                            className="h-11 cursor-pointer rounded-lg bg-nm-primary-500 px-5 text-base font-semibold text-white hover:bg-nm-primary-500 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-nm-info-500"
                          >
                            <a href={project.demo_url} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="size-[18px]" />
                              {t("projects.liveDemo")}
                            </a>
                          </Button>
                        )}
                        <Button
                          asChild
                          variant="outline"
                          className="h-11 cursor-pointer rounded-lg border-nm-neutral-800 bg-transparent px-5 text-base font-semibold text-nm-neutral-100 hover:border-nm-neutral-600 hover:bg-nm-neutral-100/5 hover:text-nm-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-nm-info-500"
                        >
                          <a href={project.github_url} target="_blank" rel="noopener noreferrer">
                            <Github className="size-[18px]" />
                            {t("projects.code")}
                          </a>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Darken the side cards with an overlay: animating opacity is smoother than a filter. */}
                  <motion.div
                    aria-hidden
                    initial={false}
                    animate={{ opacity: style.dim }}
                    transition={transition}
                    className="pointer-events-none absolute inset-0 z-[4] bg-[#0a0a0f]"
                  />

                  {isClickableSide && (
                    <button
                      type="button"
                      onClick={() => goTo(index)}
                      aria-label={`${t("projects.carousel.show")} ${project.title}`}
                      className="absolute inset-0 z-[5] cursor-pointer rounded-2xl bg-transparent transition-colors hover:bg-nm-neutral-100/7 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-nm-info-500"
                    />
                  )}
                </motion.div>
              );
            })}
        </motion.div>

        <ArrowButton label={t("projects.carousel.next")} onClick={next} className="hidden lg:flex">
          <ChevronRight className="size-6" />
        </ArrowButton>
      </div>

      <div className="mt-6 flex items-center justify-center gap-3 sm:gap-4">
        <ArrowButton label={t("projects.carousel.previous")} onClick={prev} className="flex size-11 lg:hidden">
          <ChevronLeft className="size-5" />
        </ArrowButton>

        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          aria-label={pauseLabel}
          title={pauseLabel}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-nm-neutral-800 text-nm-neutral-100 transition-[border-color,box-shadow] duration-300 hover:border-nm-primary-500 hover:shadow-[0_0_24px_rgb(138_0_255/0.35)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-nm-info-500"
        >
          {paused ? <Play className="size-[18px]" /> : <Pause className="size-[18px]" />}
        </button>

        <div role="group" aria-label={t("projects.carousel.choose")} className="flex gap-1">
          {projects.map((project, index) => (
            <button
              key={project.title}
              type="button"
              onClick={() => goTo(index)}
              aria-label={`${t("projects.carousel.goTo")} ${project.title}`}
              aria-current={index === active ? "true" : undefined}
              className="flex h-11 w-8 shrink-0 cursor-pointer items-center sm:w-12 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-nm-info-500"
            >
              <span className="relative block h-1 w-full overflow-hidden rounded-full bg-nm-neutral-900">
                {index === active && (
                  <motion.span
                    className="absolute inset-0 origin-left rounded-full bg-nm-primary-500"
                    style={{ scaleX: reduceMotion || count === 1 ? 1 : progress }}
                  />
                )}
              </span>
            </button>
          ))}
        </div>

        <ArrowButton label={t("projects.carousel.next")} onClick={next} className="flex size-11 lg:hidden">
          <ChevronRight className="size-5" />
        </ArrowButton>
      </div>
    </div>
  );
}
