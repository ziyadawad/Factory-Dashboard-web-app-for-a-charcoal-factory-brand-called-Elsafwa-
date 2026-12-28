// إطار تطبيق المناديب: إضاءة برتقاني دافية بتتنفس ورا الهيدر وإضاءة زرقا خفيفة تحت، والصفحة بتعمل scroll.
// تحت على الموبايل مكان لشريط التابات (--rep-tabbar)
// The rep app frame: a slow breathing warm orange glow behind the header, a faint blue glow at the bottom, a scrolling
// page. At the bottom on phones, room for the tab bar (--rep-tabbar)
// wide = المصنع على لابتوب: الشاشة كلها من غير سكرول، وكل عمود بيتزحلق لوحده - the factory on a laptop: the whole screen, no page scroll, each column scrolls on its own
export default function RepShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="rep-app fixed inset-0 overflow-y-auto overscroll-contain bg-background">
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="rep-glow-top absolute -top-56 left-1/2 h-[520px] w-[640px] rounded-full" />
        <div className="rep-glow-bottom absolute -bottom-64 left-1/2 h-[460px] w-[720px] -translate-x-1/2 rounded-full" />
      </div>
      <div data-wide={wide || undefined} className={wide ? "rep-wide relative mx-auto flex h-full w-full max-w-[1800px] flex-col px-6 pb-4 pt-3" : "relative mx-auto w-full max-w-[560px] px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[calc(var(--rep-tabbar)+1.5rem)]"}>
        {children}
      </div>
    </div>
  );
}
