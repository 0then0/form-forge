import { Button } from "@form-forge/ui";
import {
  ArrowRight,
  CalendarClock,
  Layers,
  Server,
  Webhook,
} from "lucide-react";
import Link from "next/link";

import { getSession } from "@/auth/session";
import { BrandMark } from "@/components/brand-mark";
import { LanguageSelect } from "@/components/language-select";
import { ThemeToggle } from "@/components/theme-toggle";
import { getUiTranslation } from "@/lib/i18n/server";

const repository = "https://github.com/0then0/form-forge";

const features = [
  {
    icon: Layers,
    title: "Versioned forms",
    description:
      "Published versions stay fixed. Each response records the version it was submitted to.",
  },
  {
    icon: CalendarClock,
    title: "Scheduled intake",
    description:
      "Set opening and closing times, pause intake, or cap the number of responses.",
  },
  {
    icon: Webhook,
    title: "Webhook delivery history",
    description: "See every delivery attempt and retry failed deliveries.",
  },
  {
    icon: Server,
    title: "Self-hosting",
    description:
      "Run Form Forge on your infrastructure and keep responses and submission metadata in your database.",
  },
];

export default async function MarketingPage() {
  const [session, { t }] = await Promise.all([
    getSession(),
    getUiTranslation(),
  ]);
  const workspaceHref = session?.user?.id ? "/app" : "/login";

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-slate-200 py-4 sm:py-5">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md font-semibold tracking-tight text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
        >
          <BrandMark />
          <span>Form Forge</span>
        </Link>
        <div className="flex max-w-full flex-wrap items-center gap-2 sm:gap-3">
          <LanguageSelect />
          <ThemeToggle />
        </div>
      </header>
      <main>
        <section className="max-w-3xl py-10 sm:py-12 lg:py-14">
          <h1 className="text-[2.125rem] leading-tight font-semibold tracking-tight text-balance text-slate-950 sm:text-5xl lg:text-6xl">
            {t("Create forms and collect responses")}
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
            {t("Share a form by link or embed it on your site.")}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild>
              <Link href={workspaceHref}>
                {t("Open workspace")}{" "}
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <a href={repository}>{t("View on GitHub")}</a>
            </Button>
          </div>
        </section>
        <section
          aria-label={t("Features")}
          className="grid gap-x-10 sm:grid-cols-2"
        >
          {features.map(({ icon: Icon, title, description }) => (
            <article
              key={title}
              className="flex min-w-0 items-start gap-4 border-t border-slate-200 py-5 sm:py-6"
            >
              <Icon
                className="mt-0.5 size-5 shrink-0 text-blue-700"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2 className="font-semibold text-slate-950">{t(title)}</h2>
                <p className="mt-1 max-w-md text-sm leading-6 text-slate-600">
                  {t(description)}
                </p>
              </div>
            </article>
          ))}
        </section>
      </main>
      <footer className="mt-2 flex flex-wrap items-start justify-between gap-x-8 gap-y-3 border-t border-slate-200 py-5 text-sm leading-6 text-slate-600 sm:py-6">
        <p className="max-w-3xl">
          {t(
            "Form Forge includes no product analytics or advertising trackers and sends no usage reports to the project authors. Deployment owners can enable Sentry for error and performance reporting.",
          )}
        </p>
        <a
          href={`${repository}/blob/main/LICENSE`}
          className="rounded-sm text-blue-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
        >
          {t("Apache 2.0 license")}
        </a>
      </footer>
    </div>
  );
}
