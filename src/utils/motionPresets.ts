import type { Transition, Variants } from "motion/react";

export const SNAPPY_SPRING: Transition = {
  duration: 0.08,
  ease: [0.22, 1, 0.36, 1],
};

export const FOLLOW_THROUGH_SPRING: Transition = {
  duration: 0.09,
  ease: [0.22, 1, 0.36, 1],
};

export const SLOW_IN_OUT_TRANSITION: Transition = {
  duration: 0.09,
  ease: [0.45, 0, 0.55, 1],
};

export const SQUASH_TAP = {
  scale: 0.97,
  transition: { duration: 0.04, ease: [0.45, 0, 0.55, 1] as const },
};

export const ANTICIPATION_HOVER = {
  y: -1,
  transition: { duration: 0.07, ease: [0.45, 0, 0.55, 1] as const },
};

export const STAGED_BACKDROP: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.07, ease: [0.45, 0, 0.55, 1] },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.06, ease: [0.45, 0, 0.55, 1] },
  },
};

export const ARC_MODAL_VARIANTS: Variants = {
  hidden: {
    opacity: 0,
    y: 6,
    scale: 0.99,
  },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: FOLLOW_THROUGH_SPRING,
  },
  exit: {
    opacity: 0,
    y: 4,
    scale: 0.99,
    transition: { duration: 0.06, ease: [0.45, 0, 0.55, 1] },
  },
};

export const POSE_STAGE_VARIANTS: Variants = {
  hidden: {
    opacity: 0,
    y: 4,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: SNAPPY_SPRING,
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.06, ease: [0.45, 0, 0.55, 1] },
  },
};

export const FEED_ROW_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 2 },
  visible: () => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.07, ease: [0.22, 1, 0.36, 1] },
  }),
};
