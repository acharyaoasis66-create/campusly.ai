import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface CollapsibleListItemProps {
  children: React.ReactNode;
  axis?: 'y' | 'x';
  className?: string;
}

export function CollapsibleListItem({
  children,
  axis = 'y',
  className = '',
}: CollapsibleListItemProps) {
  const prefersReduced = useReducedMotion();

  if (axis === 'x') {
    return (
      <motion.div
        layout={!prefersReduced}
        initial={false}
        animate={{ opacity: 1, scale: 1 }}
        exit={
          prefersReduced
            ? { opacity: 0, transition: { duration: 0.12 } }
            : {
                opacity: 0,
                width: 0,
                minWidth: 0,
                marginLeft: 0,
                marginRight: 0,
                paddingLeft: 0,
                paddingRight: 0,
                scale: 0.9,
                overflow: 'hidden',
                transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
              }
        }
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className={className}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      layout={!prefersReduced}
      initial={false}
      animate={{ opacity: 1, scale: 1 }}
      exit={
        prefersReduced
          ? { opacity: 0, transition: { duration: 0.12 } }
          : {
              opacity: 0,
              height: 0,
              marginTop: 0,
              marginBottom: 0,
              paddingTop: 0,
              paddingBottom: 0,
              scale: 0.97,
              overflow: 'hidden',
              transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] },
            }
      }
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
