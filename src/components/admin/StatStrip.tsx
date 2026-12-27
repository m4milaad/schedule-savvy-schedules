import { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { Count, calm } from '@/components/ui/motion';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

/** Percentage with a thin bar; under the 75% attendance rule it reads in the destructive colour. */
export const AttendanceBar = ({ value, threshold = 75 }: { value: number; threshold?: number | null }) => {
  const bar = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (!calm()) gsap.from(bar.current, { clipPath: 'inset(0 100% 0 0)', duration: 0.7, ease: 'power3.out', clearProps: 'clipPath' });
  });
  return <div className="flex items-center gap-2">
    <Progress ref={bar} value={value} className="h-1.5 w-20" aria-hidden />
    <span className={cn("text-sm tabular-nums", threshold !== null && value < threshold ? "text-destructive" : "text-muted-foreground")}>
      {value}%
    </span>
  </div>;
};

/** "82%" or 12 runs up from zero; anything else, such as "—", stays as it is. */
const Figure = ({ value }: { value: string | number }) => {
  const [, digits, suffix] = /^(\d+)(%?)$/.exec(String(value)) ?? [];
  return digits ? <Count value={Number(digits)} from={0} suffix={suffix} /> : <>{value}</>;
};

/** A divided row of label + big number, same look as the Overview "Records" card. */
export const StatStrip = ({ stats, className }: {
  stats: { label: string; value: string | number; muted?: boolean }[];
  className?: string;
}) => (
  <dl className={cn("-mb-px -mr-px grid grid-cols-2 border-t sm:flex", className)}>
    {stats.map((s) => (
      <div key={s.label} className="border-b border-r px-5 py-4 sm:flex-1">
        <dt className="text-sm text-muted-foreground">{s.label}</dt>
        <dd className={cn("mt-1 text-2xl tabular-nums", s.muted && "text-muted-foreground")}><Figure value={s.value} /></dd>
      </div>
    ))}
  </dl>
);
