import { Recap } from "./Recap";
import type { Rates } from "./energy/sets";
import { usePage } from "./site";
import { Consent } from "./Privacy";
import { Policies, version } from "./Policies";
import { Today } from "./Today";
import { elapsedMs, useStopwatch } from "./stopwatch";
import { t, useLanguage } from "./i18n";
import { clearWorkout, discardDraft, readWorkout } from "./workout";
import { connectGoogle, GoogleSetup, PendingGoogle } from "./Google";
import { useEffect, useMemo, useRef, useState } from "react";
import { Load, Skeleton } from "./Load";
import { intake, read, trainingDay } from "./pages";
import { api, message } from "./api";
import { Booking, exercises, localDay, Plan } from "./domain";
import { Calculators } from "./Calculators";
import { Calendar } from "./Calendar";
import { Food } from "./Food";
import { Account, Profile } from "./Profile";
import { Login } from "./Login";
import { Brand, ThemeSwitch } from "./Theme";
import { Insights } from "./Insights";
import { Plans, Training } from "./Training";
import { useDiary, type Journal } from "./useDiary";
import { logout, notifySessionChange, watchSession } from "./session";


type GuestBatch = Journal["data"] & { goals: Journal["goals"]; batchId: string };

function Registration({ batch, back, enter }: {
    batch: GuestBatch;
    back: () => void;
    enter: (value: Account) => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [verified, setVerified] = useState<Account>();
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        return () => node.close();
    }, []);
    return <dialog className="guest-registration" ref={dialog} aria-label={t("Zapisz wpisy gościa")}
        onCancel={event => {
            event.preventDefault();
            if (!verified && !dialog.current?.querySelector('[aria-busy="true"]')) back();
        }}>
        {verified ? <Consent registered account={verified} update={enter} exit={back}
            guest={{ ...batch, workoutKey: verified.workoutKey }} /> :
            <Login notice="" back={back} enter={value => {
                notifySessionChange();
                setVerified(value);
                if (dialog.current) dialog.current.scrollTop = 0;
            }} />}
    </dialog>;
}

type WorkspaceProps = {
    account: Account;
    update: (account: Account) => void;
    exit: (notice: string) => void;
};

function Workspace({ account, update, exit }: WorkspaceProps) {
    const language = useLanguage();
    const pages = [t("Trening"), t("Plany"), t("Dieta"), t("Postępy"), t("Kalkulatory")];
    const { email } = account;
    const [clock, setClock] = useState<HTMLSpanElement | null>(null);
    const [saved] = useState(() => readWorkout(account.workoutKey));
    const journal = useDiary(!email, () => exit(t("Sesja wygasła. Zaloguj się ponownie.")), account.demo);
    const timer = useStopwatch(journal, account.workoutKey);
    const [page, setPage] = useState(saved || timer.watch ? 0 : 6);
    const [batch, setBatch] = useState<GuestBatch>();
    usePage(batch ? "register" : (["training", "plans", "food", "progress", "calculators", "account", "today"] as const)[page]);
    const [opened, setOpened] = useState(page === 0);
    const [insight, setInsight] = useState(0);
    const [workoutDay, setWorkoutDay] = useState(timer.watch?.day ?? saved?.day ?? localDay());
    const [foodDay, setFoodDay] = useState(localDay());
    const day = page === 2 ? foodDay : workoutDay;
    const [plan, setPlan] = useState<Plan | undefined>(saved?.plan);
    const [stats, setStats] = useState<{ kg: number | null; rates?: Rates }>();
    const [run, setRun] = useState(0);
    const names = useMemo(() => new Set([...exercises.map(t), ...journal.data.sets.map(item => item.exercise)]),
        [journal.data.sets, language]);
    const dated = page === 0 || page === 2;
    const weekday = new Date(day + "T12:00:00").toLocaleDateString(t("pl-PL"), { weekday: "long" });
    const dateLabel = day === localDay() ? t("Dzisiaj") : weekday[0].toUpperCase() + weekday.slice(1);
    const titles = [t("Trening"), t("Plany treningowe"), t("Posiłki"), t("Twoje postępy"), t("Kalkulatory"), t("Konto")];

    useEffect(() => {
        if (!journal.ready || !plan || plan.id === 0) return;
        const latest = journal.data.plans.find(item => item.id === plan.id);
        if (JSON.stringify(latest) !== JSON.stringify(plan)) {
            if (account.workoutKey) discardDraft();
            setPlan(undefined);
            setRun(value => value + 1);
        }
    }, [journal.data.plans, journal.ready, plan]);

    async function resetTraining(date: string, selected?: Plan, start = false) {
        if (!await timer.finish(true)) return;
        if (account.workoutKey) clearWorkout();
        setWorkoutDay(date);
        setPlan(selected);
        setRun(previous => previous + 1);
        if (start) {
            timer.restart(date);
            navigate(0);
        }
    }

    function start(selected?: Plan) {
        void resetTraining(localDay(), selected, true);
    }

    function showProgress(index: number) {
        setInsight(index);
        navigate(3);
    }

    function navigate(index: number) {
        if (index !== 3) setStats(undefined);
        if (index === 0) setOpened(true);
        setPage(index);
        window.scrollTo(0, 0);
    }

    useEffect(() => {
        window.scrollTo(0, 0);
        if (!("serviceWorker" in navigator)) return;
        function onNotification(event: MessageEvent) {
            if (event.data === "open-training") navigate(0);
        }
        navigator.serviceWorker.addEventListener("message", onNotification);
        return () => navigator.serviceWorker.removeEventListener("message", onNotification);
    }, []);

    function registerGuest() {
        if (email || account.demo || journal.busy) return;
        const watch = timer.watch;
        const seconds = watch && Math.floor(elapsedMs(watch, Date.now()) / 1000);
        const sets = journal.data.sets.map(row => watch && row.workoutId === watch.id
            ? { ...row, durationSeconds: seconds } : row);
        setBatch({ ...journal.data, sets, goals: journal.goals, batchId: crypto.randomUUID() });
    }

    async function leave() {
        if (email) exit(await logout());
        else if (confirm(t("Zakończyć sesję gościa? Wszystkie wpisy znikną."))) exit("");
    }

    return <>
        <a className="skip" href="#content">{t("Przejdź do treści")}</a>
        {batch && <Registration batch={batch} back={() => setBatch(undefined)} enter={value => {
            clearWorkout();
            notifySessionChange();
            update(value);
        }} />}
        <header className={email || !account.demo ? "signed-in" : undefined}>
            <div>
                <Brand />
                <nav aria-label={t("Nawigacja")}>
                    <button aria-current={page === 6 ? "page" : undefined} onClick={() => navigate(6)}>{t("Dziś")}</button>
                    {pages.map((label, index) => <button key={label} aria-label={label} aria-current={page === index ? "page" : undefined} onClick={() => index === 3 ? showProgress(0) : navigate(index)}>
                        <span className="nav-name">{label}</span>
                        {index === 0 && <span className="nav-clock" ref={setClock} aria-hidden="true" />}
                    </button>)}
                </nav>
                <div className="account">
                    {email ? <button className="profile" type="button" aria-label={account.nickname || t("Konto")} title={t("Konto")}
                        aria-current={page === 5 ? "page" : undefined} onClick={() => navigate(5)}>
                        {account.nickname && <small>{t("Konto")}</small>}
                        <span>{account.nickname || t("Konto")}</span>
                    </button> : account.demo ? <span className="user">{t("Demo")}</span> :
                        <button className="profile" type="button" disabled={journal.busy} aria-haspopup="dialog"
                            title={t("Zapisz wpisy gościa")} onClick={registerGuest}>{t("Gość")}</button>}
                    <ThemeSwitch />
                    <button className="leave" onClick={leave}>{email ? t("Wyloguj") : t("Wyjdź")}</button>
                </div>
            </div>
        </header>
        <main id="content" tabIndex={-1} className="workspace">
            {page !== 6 && <div className="heading">
                <h1>{titles[page]}{dated && <span>{dateLabel}</span>}</h1>
                {dated && <Calendar day={day} change={page === 2 ? setFoodDay : value => void resetTraining(value)} />}
            </div>}
            {!email && <p className="guest">{account.demo ? t("Dane przykładowe. Zmiany znikną po wyjściu lub odświeżeniu strony.") : t("Wpisy gościa znikną po wyjściu lub odświeżeniu strony.")}</p>}
            <datalist id="exercises">{Array.from(names, name => <option key={name} value={name} />)}</datalist>
            {journal.error && <p role="alert">{journal.error}</p>}
            {journal.ready ? <>
                {opened && <div hidden={page !== 0}>
                    <Load key={workoutDay} journal={journal} request={signal => trainingDay(workoutDay, signal)}>
                        {() => <Training clock={clock} timer={timer} end={async (kg, rates) => {
                            const logged = journal.data.sets.some(row => row.workoutId === timer.watch?.id && !!timer.watch);
                            if (!await timer.finish(false, kg)) return;
                            setStats(logged ? { kg, rates } : undefined);
                            clearWorkout();
                            setPlan(undefined);
                            setRun(value => value + 1);
                            showProgress(4);
                        }} key={run} workoutKey={account.workoutKey}
                            restore={!run ? saved : undefined} day={workoutDay} journal={journal} plan={plan} changePlan={setPlan} openPlans={() => navigate(1)} />}
                    </Load>
                </div>}
                {page === 6 && <Today journal={journal} timer={timer} start={start} plans={() => navigate(1)}
                    food={() => { setFoodDay(localDay()); navigate(2); }} history={() => showProgress(4)}
                    goals={() => navigate(4)} weight={() => showProgress(1)} resume={() => navigate(0)} />}
                {page === 1 && <Load journal={journal} request={async signal => ({ data: { schedule: await read<Booking[]>("schedule", signal) } })}>
                    {() => <Plans journal={journal} start={start} />}
                </Load>}
                {page === 2 && <Food key={day} journal={journal} day={day} />}
                {page === 3 && stats && <Recap journal={journal} {...stats} />}
                {page === 3 && <Insights journal={journal} start={start} initial={insight} />}
                {(page === 4 || page === 5) && <Load journal={journal} request={signal => intake(localDay(), signal)}>
                    {() => page === 4 ? <Calculators journal={journal} /> :
                        <Profile account={account} update={update} journal={journal} exit={exit} />}
                </Load>}
            </> : journal.busy ? <Skeleton /> : <button onClick={journal.load}>{t("Spróbuj ponownie")}</button>}
            <Policies />
        </main>
    </>;
}

export default function App() {
    useLanguage();
    const [proof, setProof] = useState<PendingGoogle>();
    const [account, setAccount] = useState<Account | null>();
    const [notice, setNotice] = useState("");

    const pending = !!account?.email && account.consent !== version;
    const created = pending && location.pathname === "/thanks" && history.state?.registered === true;

    useEffect(() => {
        if (account !== undefined && !created && /^\/thanks\/?$/.test(location.pathname)) {
            history.replaceState(null, "", "/");
        }
    }, [account, created]);

    function enter(value: Account, registered = false) {
        if (registered && value.consent !== version) history.replaceState({ registered: true }, "", "/thanks");
        clearWorkout();
        if (value.email) notifySessionChange();
        setAccount(value);
    }

    useEffect(() => {
        const controller = new AbortController();
        const stop = watchSession(() => {
            controller.abort();
            clearWorkout();
            setProof(undefined);
            setAccount(current => current && !current.email ? current : null);
        });
        function restore(event: PageTransitionEvent) {
            if (event.persisted) location.reload();
        }
        function hide(event: PageTransitionEvent) {
            if (event.persisted) document.getElementById("root")!.hidden = true;
        }
        window.addEventListener("pageshow", restore);
        window.addEventListener("pagehide", hide);
        if (location.pathname === "/auth/google/callback") {
            connectGoogle().then(result => {
                if (controller.signal.aborted) return;
                if ("pending" in result) setProof(result);
                else enter(result);
            }).catch(error => {
                setNotice(message(error));
                setAccount(null);
            });
        } else {
            api<Account>("/api/auth/me", undefined, "GET", controller.signal)
                .then(result => {
                    if (controller.signal.aborted) return;
                    if (!result.email) clearWorkout();
                    setAccount(result.email ? result : null);
                })
                .catch(() => {
                    if (controller.signal.aborted) return;
                    setNotice(t("Brak połączenia z kontem. Możesz użyć trybu gościa."));
                    setAccount(null);
                });
        }
        return () => {
            controller.abort();
            stop();
            window.removeEventListener("pageshow", restore);
            window.removeEventListener("pagehide", hide);
        };
    }, []);

    if (proof) return <GoogleSetup proof={proof} enter={value => {
        setProof(undefined);
        enter(value, !proof.existing);
    }} back={() => { setProof(undefined); setAccount(null); }} />;
    if (account === undefined) return <main className="loading"><Brand /><Skeleton compact /></main>;
    if (account === null) return <Login enter={enter} notice={notice} />;
    function exit(text: string) {
        clearWorkout();
        if (account?.email) notifySessionChange();
        setNotice(text);
        setAccount(null);
    }
    if (pending) return <Consent registered={created} account={account} update={setAccount} exit={exit} />;
    return <Workspace key={account.workoutKey} account={account} update={setAccount} exit={exit} />;
}
