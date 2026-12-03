// إطار تطبيق المناديب: إضاءة برتقاني دافية بتتنفس ورا الهيدر وإضاءة زرقا خفيفة تحت، والصفحة بتعمل scroll.
// تحت على الموبايل مكان لشريط التابات (--rep-tabbar)
// The rep app frame: a slow breathing warm orange glow behind the header, a faint blue glow at the bottom, a scrolling
// page. At the bottom on phones, room for the tab bar (--rep-tabbar)
export default function RepShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="rep-app fixed inset-0 overflow-y-auto overscroll-contain bg-background">
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="rep-glow-top absolute -top-56 left-1/2 h-[520px] w-[640px] rounded-full" />
        <div className="rep-glow-bottom absolute -bottom-64 left-1/2 h-[460px] w-[720px] -translate-x-1/2 rounded-full" />
      </div>
      <div className="relative mx-auto w-full max-w-[560px] px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[calc(var(--rep-tabbar)+1.5rem)]">
        {children}
      </div>
    </div>
  );
}
