import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronDown,
  Globe,
  ListChecks,
  ShoppingBasket,
  Wallet,
} from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import Logo from '@/components/common/Logo';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui';
import {
  detectLandingLanguage,
  landingLanguages,
  rememberLandingLanguage,
} from '@/i18n/landingLanguage';
import { translateUiKey } from '@/i18n/locales';
import type { SupportedLanguage } from '@/i18n/types';
import { cn } from '@/lib/utils';

const examples = [
  { id: 'tasks', icon: ListChecks, rows: ['water', 'laundry', 'bins'] },
  { id: 'shopping', icon: ShoppingBasket, rows: ['milk', 'bread', 'coffee'] },
  { id: 'money', icon: Wallet, rows: ['rent', 'power', 'internet'], values: [1500, 135, 90] },
  { id: 'calendar', icon: CalendarDays, rows: ['vet', 'delivery', 'dinner'], values: [9, 14, 20] },
];

const heading = 'font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl';
const wrap = 'mx-auto w-full max-w-[1280px] px-6 sm:px-10 lg:px-16';

function Demo({ language }: { language: SupportedLanguage }) {
  const t = (key: string) => translateUiKey(key, language);
  const [selected, select] = useState(examples[0]);
  const [done, setDone] = useState(['water']);
  const currency = new Intl.NumberFormat(language, { style: 'currency', currency: 'BRL' });
  const time = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' });
  const completed = selected.rows.filter((row) => done.includes(row)).length;
  const summary =
    selected.id === 'money' && selected.values ? (
      currency.format(selected.values.reduce((sum, amount) => sum + amount, 0))
    ) : selected.id === 'calendar' ? (
      <CalendarDays aria-hidden className="size-5" />
    ) : (
      `${completed} / ${selected.rows.length}`
    );

  return (
    <section id="recursos" className="bg-secondary/70 py-10 sm:py-16">
      <div className={wrap}>
        <h2 className={cn(heading, 'text-center')}>{t('landing.demo')}</h2>
        <div
          role="group"
          aria-label={t('landing.features')}
          className="mx-auto mt-6 grid max-w-3xl grid-cols-2 gap-2 sm:mt-9 sm:grid-cols-4"
        >
          {examples.map((example) => (
            <Button
              key={example.id}
              variant={selected === example ? 'default' : 'ghost'}
              aria-pressed={selected === example}
              onClick={() => select(example)}
              className="h-12 rounded-full text-base motion-reduce:transition-none"
            >
              <example.icon aria-hidden />
              {t('landing.' + example.id)}
            </Button>
          ))}
        </div>
        <div className="mx-auto mt-6 grid max-w-5xl items-center gap-5 md:mt-12 md:grid-cols-2 md:gap-12 lg:gap-20">
          <div className="relative mx-auto aspect-[5/4] w-full max-w-[16rem] sm:max-w-xs md:max-w-none">
            {examples.map(({ id }) => (
              <img
                key={id}
                alt=""
                src={`/assets/ninho-${id}.webp`}
                loading="lazy"
                decoding="async"
                className={cn(
                  'absolute inset-0 size-full object-contain drop-shadow-lg motion-safe:transition-opacity motion-safe:duration-300',
                  id === selected.id ? 'opacity-100' : 'opacity-0'
                )}
              />
            ))}
          </div>
          <div>
            <div aria-live="polite" className="text-center md:text-left">
              <h3 className="font-display text-2xl font-bold tracking-tight lg:text-3xl">
                {t('landing.' + selected.id + 'Title')}
              </h3>
              <p className="mt-2 text-base leading-relaxed text-foreground/75 sm:text-lg">
                {t('landing.' + selected.id + 'Text')}
              </p>
            </div>
            <div className="mt-5 rounded-3xl bg-card px-5 py-2 shadow-card sm:px-6">
              <div
                className="flex min-h-12 items-center justify-between gap-2 border-b border-border text-sm font-semibold"
                role="status"
              >
                {t('landing.' + selected.id + 'Summary')}
                <span className="whitespace-nowrap tabular-nums text-primary">{summary}</span>
              </div>
              <ul className="divide-y divide-border">
                {selected.rows.map((row, index) => (
                  <li key={row}>
                    {selected.values ? (
                      <div className="flex min-h-14 items-center justify-between gap-2">
                        {t('landing.' + row)}
                        <strong className="text-sm">
                          {selected.id === 'money'
                            ? currency.format(selected.values[index])
                            : time.format(new Date(2026, 0, 1, selected.values[index]))}
                        </strong>
                      </div>
                    ) : (
                      <label className="flex min-h-14 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          className="peer size-5 accent-primary"
                          checked={done.includes(row)}
                          onChange={(event) =>
                            setDone(
                              event.target.checked
                                ? [...done, row]
                                : done.filter((item) => item !== row)
                            )
                          }
                        />
                        <span className="peer-checked:text-muted-foreground peer-checked:line-through">
                          {t('landing.' + row)}
                        </span>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function LanguageMenu({ language }: { language: SupportedLanguage }) {
  const current = landingLanguages.find(({ value }) => value === language);
  const label = translateUiKey('settings.general.languageLabel', language);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-11 gap-1 rounded-full px-2 font-semibold sm:gap-2"
          aria-label={label + ', ' + current?.nativeLabel}
        >
          <Globe aria-hidden />
          {current?.code.toUpperCase()}
          <ChevronDown aria-hidden className="hidden sm:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {landingLanguages.map(({ code, value, nativeLabel }) => (
          <DropdownMenuItem key={code} asChild className="min-h-11 cursor-pointer justify-between">
            <Link
              to={'/' + code}
              lang={value}
              hrefLang={value}
              aria-current={value === language ? 'true' : undefined}
              onClick={() => rememberLandingLanguage(value)}
            >
              {nativeLabel}
              {value === language && <Check aria-hidden className="size-4 text-primary" />}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function Landing({
  signedIn,
  language = detectLandingLanguage(),
}: {
  signedIn: boolean;
  language?: SupportedLanguage;
}) {
  const t = (key: string) => translateUiKey(key, language);
  useLayoutEffect(() => {
    const previous = document.documentElement.lang;
    const title = document.title;
    document.documentElement.lang = language;
    const prefix = title.match(/^\[(DEV|STAGING)\] /)?.[0] ?? '';
    document.title =
      prefix +
      translateUiKey('landing.brand', language) +
      ' — ' +
      translateUiKey('landing.title', language) +
      ' ' +
      translateUiKey('landing.accent', language);
    return () => {
      document.documentElement.lang = previous;
      document.title = title;
    };
  }, [language]);
  const action = (
    <Button
      asChild
      className="h-11 rounded-full px-3 font-semibold motion-reduce:transition-none sm:px-5"
    >
      <Link to={signedIn ? '/dashboard' : '/register'}>
        {t(signedIn ? 'landing.open' : 'landing.register')}
      </Link>
    </Button>
  );
  return (
    <div id="inicio" className="min-h-screen bg-background text-foreground">
      <header className={cn(wrap, 'flex h-20 items-center justify-between gap-2 px-3 lg:h-24')}>
        <a
          href="#inicio"
          className="font-display flex items-center gap-1 text-xl font-extrabold tracking-tight sm:text-3xl"
        >
          <span className="hidden sm:block">
            <Logo showText={false} />
          </span>
          {t('landing.brand')}
        </a>
        <nav className="hidden gap-9 text-sm font-semibold lg:flex">
          <a className="hover:text-primary" href="#recursos">
            {t('landing.features')}
          </a>
          <a className="hover:text-primary" href="#como-funciona">
            {t('landing.how')}
          </a>
          <a className="hover:text-primary" href="#duvidas">
            {t('landing.faq')}
          </a>
        </nav>
        <div className="flex items-center gap-2 sm:gap-6">
          <LanguageMenu language={language} />
          {!signedIn && (
            <Link className="py-3 text-sm font-semibold hover:text-primary" to="/login">
              {t('landing.signIn')}
            </Link>
          )}
          {action}
        </div>
      </header>
      <main>
        <section
          className={cn(
            wrap,
            'grid items-center gap-14 pb-16 pt-10 text-center md:grid-cols-[45%_1fr] md:gap-8 md:pb-24 md:pt-16 md:text-left xl:pb-28 xl:pt-20'
          )}
        >
          <div>
            <h1 className="font-display text-[clamp(3.25rem,6.3vw,5.6rem)] font-extrabold leading-[1.08] tracking-[-0.04em]">
              {t('landing.title')} <br />
              <span className="relative inline-block text-primary">
                {t('landing.accent')}
                <svg
                  aria-hidden
                  viewBox="0 0 300 15"
                  preserveAspectRatio="none"
                  className="absolute -bottom-3 left-0 h-4 w-full fill-current opacity-70"
                >
                  <path d="M2 12Q112 -7 291 7Q305 11 291 11Q144 4 9 15Q-2 15 2 12Z" />
                </svg>
              </span>
            </h1>
            <p className="mx-auto mb-8 mt-9 max-w-[25rem] text-lg leading-relaxed text-foreground/75 md:mx-0 lg:text-xl lg:leading-relaxed">
              {t('landing.body')}
            </p>
            <Button
              asChild
              size="lg"
              className="h-14 gap-4 rounded-full text-base font-semibold motion-reduce:transition-none"
            >
              <a href="#recursos">
                {t('landing.explore')}
                <ArrowDown aria-hidden />
              </a>
            </Button>
          </div>
          <div
            aria-hidden
            className="relative mx-auto w-[94%] max-w-lg text-left text-xs font-semibold md:w-full md:max-w-none lg:text-sm"
          >
            <img
              src="/assets/ninho-home.webp"
              width="1402"
              height="1122"
              alt=""
              className="w-full drop-shadow-xl"
            />
            <div className="absolute -left-[5%] top-[5%] flex items-center gap-2 rounded-2xl bg-card p-3 shadow-lg lg:gap-3 lg:p-4">
              <Check
                className="size-6 rounded-full bg-[var(--success)] p-1 text-[var(--success-foreground)]"
                strokeWidth={3}
              />
              {t('landing.water')}
            </div>
            <div className="absolute -right-[5%] bottom-[9%] flex items-center gap-3 rounded-2xl bg-card p-3 shadow-lg lg:p-4">
              <ShoppingBasket className="size-9 rounded-xl bg-primary/10 p-2 text-primary lg:size-11 lg:p-2.5" />
              <div>
                {t('landing.list')}
                <span className="block font-normal text-muted-foreground">
                  {t('landing.items')}
                </span>
              </div>
            </div>
          </div>
        </section>
        <Demo language={language} />
        <section id="como-funciona" className={cn(wrap, 'py-20')}>
          <h2 className={heading}>{t('landing.how')}</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <li key={n} className="border-t border-border pt-5">
                <span aria-hidden className="font-display text-2xl font-bold text-primary">
                  0{n}
                </span>
                <h3 className="mb-2 mt-4 text-xl font-bold">{t('landing.step' + n)}</h3>
                <p className="leading-relaxed text-foreground/75">{t('landing.detail' + n)}</p>
              </li>
            ))}
          </ol>
        </section>
        <section id="duvidas" className={cn(wrap, 'grid gap-8 pb-20 md:grid-cols-[1fr_2fr]')}>
          <h2 className={heading}>{t('landing.faq')}</h2>
          <Accordion type="single" collapsible>
            {[1, 2, 3].map((n) => (
              <AccordionItem key={n} value={String(n)}>
                <AccordionTrigger className="text-base font-semibold motion-reduce:[&_svg]:transition-none">
                  {t('landing.question' + n)}
                </AccordionTrigger>
                <AccordionContent className="text-base motion-reduce:!animate-none">
                  {t('landing.answer' + n)}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
        {!signedIn && (
          <section className="bg-secondary/70 py-14 text-center sm:py-20">
            <div className={wrap}>
              <h2 className={heading}>{t('landing.finish')}</h2>
              <p className="mb-6 mt-4 text-lg text-foreground/75">{t('landing.finishText')}</p>
              {action}
            </div>
          </section>
        )}
      </main>
      <footer className={cn(wrap, 'flex items-center justify-between border-t border-border py-8')}>
        <a href="#inicio" className="font-display flex items-center gap-2 text-xl font-bold">
          {t('landing.brand')}
          <ArrowUp className="size-4" aria-hidden />
        </a>
        {signedIn ? (
          action
        ) : (
          <Link className="py-3 text-sm font-semibold hover:text-primary" to="/login">
            {t('landing.signIn')}
          </Link>
        )}
      </footer>
    </div>
  );
}
