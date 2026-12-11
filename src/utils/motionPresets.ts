import type { Transition, Variants } from "motion/react";

// 9. Snappy Timing + 5. Follow Through + 6. Slow In & Slow Out easing curves
export const SNAPPY_SPRING: Transition = {
  type: "spring",
  stiffness: 480,
  damping: 26,
  mass: 0.78,
};

export const FOLLOW_THROUGH_SPRING: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 19,
  mass: 0.85,
};

export const SLOW_IN_OUT_TRANSITION: Transition = {
  duration: 0.24,
  ease: [0.45, 0, 0.55, 1],
};

// 1. Squash & Stretch + 2. Anticipation tactile tap & hover props
export const SQUASH_TAP = {
  scaleX: 1.06,
  scaleY: 0.91,
  transition: { duration: 0.08, ease: [0.45, 0, 0.55, 1] as const },
};

export const ANTICIPATION_HOVER = {
  y: -1.5,
  scale: 1.02,
  transition: { duration: 0.14, ease: [0.45, 0, 0.55, 1] as const },
};

// 3. Staging the Focus backdrop overlay variants
export const STAGED_BACKDROP: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.18, ease: [0.45, 0, 0.55, 1] },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.14, ease: [0.45, 0, 0.55, 1] },
  },
};

// 2. Anticipation + 5. Follow Through + 7. Moving in Arcs modal surface variants
export const ARC_MODAL_VARIANTS: Variants = {
  hidden: {
    opacity: 0,
    x: -16,
    y: 28,
    scale: 0.92,
    rotate: -1.8,
  },
  visible: {
    opacity: 1,
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    transition: FOLLOW_THROUGH_SPRING,
  },
  exit: {
    opacity: 0,
    x: 12,
    y: 20,
    scale: 0.95,
    rotate: 1,
    transition: { duration: 0.15, ease: [0.45, 0, 0.55, 1] },
  },
};

// 4. Pose to Pose screen/stage transition variants
export const POSE_STAGE_VARIANTS: Variants = {
  hidden: {
    opacity: 0,
    y: 12,
    scale: 0.975,
  },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SNAPPY_SPRING,
  },
  exit: {
    opacity: 0,
    y: -10,
    scale: 0.98,
    transition: { duration: 0.14, ease: [0.45, 0, 0.55, 1] },
  },
};

// 8. Secondary Action staggered row variants
export const FEED_ROW_VARIANTS: Variants = {
  hidden: { opacity: 0, x: -10, y: 8, scale: 0.98 },
  visible: (index: number) => ({
    opacity: 1,
    x: 0,
    y: 0,
    scale: 1,
    transition: {
      ...SNAPPY_SPRING,
      delay: Math.min(index * 0.025, 0.2),
    },
  }),
};
