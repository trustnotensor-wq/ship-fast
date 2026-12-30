'use client'

import * as React from 'react'
import { CheckIcon } from 'lucide-react'
import { Checkbox as CheckboxPrimitive } from 'radix-ui'

import { cn } from '../../lib/utils'

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'peer size-4 shrink-0 rounded-[5px] border border-white/20 bg-white/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] outline-none transition-all duration-200 focus-visible:border-cyan-300/60 focus-visible:ring-[3px] focus-visible:ring-cyan-300/25 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-cyan-300/70 data-[state=checked]:bg-[linear-gradient(135deg,#6dfbff_0%,#25dff5_45%,#38a8ff_100%)] data-[state=checked]:text-[#00121a] data-[state=checked]:shadow-[0_0_0_1px_rgba(38,231,255,0.4)_inset,0_0_18px_rgba(38,231,255,0.32)] hover:border-cyan-300/40 hover:bg-white/[0.07]',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator
      className={cn('grid place-content-center text-current')}
    >
      <CheckIcon className="size-3.5" strokeWidth={3} />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }
