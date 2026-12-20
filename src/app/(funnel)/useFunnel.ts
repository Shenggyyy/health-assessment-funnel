import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { QuestionKey } from "@/shared/schemas/answers";
import type { PatchAnswers } from "@/shared/schemas/requests";
import { sessionIdSchema } from "@/shared/schemas/session";
import * as api from "./api";
import { fieldPrompt, labels, order, type Answers } from "./questions";

export type Page =
  QuestionKey | "welcome" | "activity" | "target" | "review" | "analysis" | "result" | "loading";
type Job = { key: QuestionKey; body: PatchAnswers };
type SaveError = { text: string; edit?: QuestionKey };
type Action = "restore" | "submit" | "result";
const storageKey = "sessionId";
const sequence: Page[] = [
  "welcome",
  "sex",
  "goal",
  "activityLevel",
  "activity",
  "age",
  "heightCm",
  "weightKg",
  "targetWeightKg",
  "target",
  "focusAreas",
  "review",
];

export function message(cause: unknown) {
  return cause instanceof api.ApiError ? cause.message : "服务异常，请稍后重试。";
}
function remembered() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return;
    const id = sessionIdSchema.safeParse(saved);
    if (id.success) return id.data;
    localStorage.removeItem(storageKey);
  } catch {
    return undefined;
  }
}
function remember(id: string | null) {
  try {
    if (id) localStorage.setItem(storageKey, id);
    else localStorage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

export function useFunnel() {
  const [page, setPage] = useState<Page>("welcome");
  const [answers, setAnswers] = useState<Answers>({});
  const [jobs, setJobs] = useState<Job[]>([]);
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState<{ action: Action; text: string } | null>(null);
  const [result, setResult] = useState<api.Result | null>(null);
  const [privateMode, setPrivateMode] = useState(false);
  const id = useRef<string | null>(null);
  const seq = useRef(0);
  const latest = useRef<Partial<Record<QuestionKey, number>>>({});
  const paymentKey = useRef<string | null>(null);
  const paying = useRef(false);
  const generation = useRef(0);
  const job = jobs[0];

  function visit(next: Page, reason = "") {
    setFieldError(reason);
    setPage(next);
  }

  function restart() {
    generation.current++;
    paymentKey.current = null;
    if (remembered() === id.current) remember(null);
    id.current = null;
    seq.current = 0;
    latest.current = {};
    setAnswers({});
    setJobs([]);
    setSaveError(null);
    setError(null);
    setResult(null);
    visit("welcome");
  }

  async function unlock() {
    const sessionId = id.current;
    if (!sessionId || paying.current) return;
    paymentKey.current ??= crypto.randomUUID();
    paying.current = true;
    try {
      await api.pay(sessionId, paymentKey.current);
    } finally {
      paying.current = false;
    }
    if (id.current !== sessionId) return;
    paymentKey.current = null;
    await load("result");
  }

  async function load(action: Action) {
    const sessionId = id.current;
    if (!sessionId) return;
    const token = ++generation.current;
    setError(null);
    setResult(null);
    visit(action === "submit" ? "analysis" : "loading");
    let stage = action;
    try {
      if (action === "restore") {
        const session = await api.getSession(sessionId);
        if (token !== generation.current) return;
        seq.current = session.maxClientSeq;
        if (session.status === "in_progress") {
          setAnswers(session.answers);
          visit(order[session.currentStep] ?? "review");
          return;
        }
      }
      if (action === "submit") {
        await Promise.all([
          api.submit(sessionId),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
        if (token !== generation.current) return;
      }
      // 即使提交已返回结果，也重新查当前权限。读取失败只重试 GET。
      stage = "result";
      let value = await api.getResult(sessionId);
      if (token !== generation.current) return;
      // 传输期间可能刚好到期。只复核一次，避免客户端时钟快时反复请求。
      if (
        value.access === "full" &&
        Date.parse(value.subscription.currentPeriodEnd) <= Date.now()
      ) {
        value = await api.getResult(sessionId);
        if (token !== generation.current) return;
      }
      setResult(value);
      visit("result");
    } catch (cause) {
      if (token !== generation.current) return;
      if (cause instanceof api.ApiError) {
        if (cause.status === 404) {
          restart();
          return;
        }
        if (stage === "submit" && cause.code === "INCOMPLETE_ANSWERS") {
          const missing = order.find((key) =>
            cause.details.some((d) => d.path === "answers." + key),
          );
          visit(missing ?? "sex", "请补充这道必答题。");
          return;
        }
        if (stage === "submit" && cause.code === "VALIDATION_ERROR") {
          const hint = cause.details.find((d) => d.path === "answers.targetWeightKg")?.issue;
          visit(
            "targetWeightKg",
            hint && hint !== cause.message ? hint : "请检查目标体重是否符合所选目标。",
          );
          return;
        }
      }
      setError({ action: stage, text: message(cause) });
    }
  }

  const restore = useEffectEvent(() => {
    const saved = remembered();
    if (saved) {
      id.current = saved;
      void load("restore");
    }
  });
  useEffect(() => {
    const activeRequest = generation;
    restore();
    return () => {
      activeRequest.current++;
    };
  }, []);

  // 离开结果页时卸载旧数据。重新进入和权益到期时均让服务器重新鉴权。
  const refresh = useEffectEvent(() => {
    if (page === "result" && !paying.current) void load("result");
  });
  useEffect(() => {
    if (!result) return;
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const revisit = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", revisit);
    let timer: number | undefined;
    if (result.access === "full") {
      const remaining = Date.parse(result.subscription.currentPeriodEnd) - Date.now();
      if (remaining > 0)
        timer = window.setTimeout(refresh, Math.min(remaining + 50, 2_147_483_647));
    }
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", revisit);
    };
  }, [result]);

  function save(key: QuestionKey, values: Answers) {
    const clientSeq = ++seq.current;
    latest.current[key] = clientSeq;
    const next = { key, body: { clientSeq, currentStep: order.indexOf(key) + 1, answers: values } };
    setAnswers((previous) => ({ ...previous, ...values }));
    // 若用户在失败后主动改写了同一题，改用新序号，不再重发被替代的旧值。
    if (saveError && job?.key === key) {
      setJobs((previous) => [...previous.slice(1), next]);
      setSaveError(null);
    } else setJobs((previous) => [...previous, next]);
    visit(sequence[sequence.indexOf(key) + 1]);
  }

  const send = useEffectEvent(async (current: Job, cancelled: () => boolean) => {
    const { key, body } = current;
    try {
      if (!id.current) {
        const created = await api.createSession();
        if (cancelled()) return;
        id.current = created.sessionId;
        setPrivateMode(!remember(created.sessionId));
      }
      const saved = await api.patchAnswers(id.current, body);
      if (cancelled()) return;
      seq.current = Math.max(seq.current, saved.session.maxClientSeq);
      if (saved.ignored.includes(key) && latest.current[key] === body.clientSeq) {
        setAnswers((prev) => ({ ...prev, [key]: saved.session.answers[key] }));
      }
      setJobs((prev) => prev.slice(1));
    } catch (cause) {
      if (cancelled()) return;
      if (cause instanceof api.ApiError) {
        if (cause.status === 404) {
          restart();
          return;
        }
        if (cause.code === "SESSION_COMPLETED") {
          setJobs([]);
          void load("result");
          return;
        }
        if (cause.status === 422) {
          if (latest.current[key] !== body.clientSeq) {
            setJobs((prev) => prev.slice(1));
            return;
          }
          // 保留失败项并暂停队列，直到这道题被重新作答。
          setSaveError({ text: labels[key] + "需要修改。", edit: key });
          visit(key, fieldPrompt(key));
          return;
        }
      }
      setSaveError({ text: `${labels[key]}未保存。${message(cause)}` });
    }
  });

  // 只发送队首。后续作答不会重启进行中的请求，失败后保留原始请求体。
  useEffect(() => {
    if (!job || saveError) return;
    let cancelled = false;
    void send(job, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [job, saveError]);
  useEffect(() => {
    if (!job) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [job]);

  return {
    page,
    answers,
    result,
    error,
    saveError,
    fieldError,
    privateMode,
    saving: !!job,
    save,
    visit,
    restart,
    unlock,
    clearFieldError: () => setFieldError(""),
    retrySave: () => {
      if (saveError?.edit) visit(saveError.edit, fieldPrompt(saveError.edit));
      else setSaveError(null);
    },
    retry: () => {
      if (error) void load(error.action);
    },
    back: () => visit(sequence[Math.max(0, sequence.indexOf(page) - 1)]),
    next: () => visit(sequence[sequence.indexOf(page) + 1]),
    submit: () => {
      if (!job && page === "review") void load("submit");
    },
  };
}
