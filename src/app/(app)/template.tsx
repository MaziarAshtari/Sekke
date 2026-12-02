"use client";

import { motion } from "framer-motion";

/**
 * Re-mounts on every navigation, giving all app pages the same short entrance animation.
 * MotionConfig (providers.tsx) drops the movement when the OS asks for reduced motion.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}
