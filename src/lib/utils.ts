import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const merge = extendTailwindMerge({
  extend: {
    classGroups: { 'font-size': ['text-title', 'text-label', 'text-body', 'text-caption'] },
  },
});
export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
