import { useState, type ReactNode } from "react";
import { answersSchema, toTenths, type QuestionKey } from "@/shared/schemas/answers";
import {
  activity,
  answerLabel,
  areas,
  displayBmi,
  fieldPrompt,
  frequency,
  goals,
  isNumeric,
  labels,
  numbers,
  order,
  parseNumber,
  sexes,
  targetHint,
  type Numeric,
  type Answers,
} from "./questions";
import { Icon, type IconName } from "./elements";
import type { Page, useFunnel } from "./useFunnel";

type Flow = ReturnType<typeof useFunnel>;
type Drafts = Partial<Record<Numeric, string>> & {
  focusAreas?: NonNullable<Answers["focusAreas"]>;
};
type PromptProps = { flow: Flow; drafts: Drafts; edit: (draft: Drafts) => void };

function chapter(page: Page) {
  if (page === "review") return { step: 8, title: "确认信息" };
  if (page === "activity") return { step: 3, title: "活动与消耗" };
  if (page === "target") return { step: 7, title: "我的目标" };
  const step = order.findIndex((key) => key === page) + 1;
  return {
    step,
    title: step <= 2 ? "个人目标" : step === 3 ? "活动习惯" : step === 8 ? "关注部位" : "身体数据",
  };
}

export function Progress({ flow }: { flow: Flow }) {
  const { step, title } = chapter(flow.page);
  return (
    <div className="progress">
      <div className="step-row">
        <button type="button" onClick={flow.back} className="icon-btn" aria-label="返回上一步">
          <Icon name="back" size={22} />
        </button>
        <strong>{title}</strong>
        <span className="step-count">
          <b>{step}</b> / 8
        </span>
      </div>
      <progress aria-label="测评进度" value={step} max={8} />
    </div>
  );
}

function Option({
  icon,
  levels,
  selected,
  children,
  onClick,
}: {
  icon?: IconName;
  levels?: number;
  selected: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={selected} className="option" onClick={onClick}>
      <span className="mark">
        {icon ? (
          <Icon name={icon} size={23} />
        ) : (
          <span className="bars">
            {[1, 2, 3, 4].map((i) => (
              <i key={i} style={{ height: i * 4 + 4, opacity: i <= (levels ?? 0) ? 1 : 0.2 }} />
            ))}
          </span>
        )}
      </span>
      <span className="option-label">{children}</span>
      <Icon name={selected ? "check" : "right"} size={19} />
    </button>
  );
}

function NumericInput({ flow, field, edit, drafts }: PromptProps & { field: Numeric }) {
  const [attempted, setAttempted] = useState(false);
  const { answers, fieldError } = flow;
  const { range, unit, hint, example } = numbers[field];
  const text = drafts[field] ?? String(answers[field] ?? "");
  const value = parseNumber(field, text);
  const invalid = value === undefined && (attempted || text.length > 0);
  const weight = field === "targetWeightKg" || field === "weightKg";
  const bmi = weight && value && answers.heightCm ? displayBmi(value, answers.heightCm) : undefined;
  const warning = field === "targetWeightKg" && value ? targetHint(value, answers) : undefined;
  const error = fieldError || (invalid ? fieldPrompt(field) : warning);
  return (
    <form
      className="numeric"
      onSubmit={(event) => {
        event.preventDefault();
        if (value === undefined) {
          setAttempted(true);
          return;
        }
        edit({ [field]: undefined });
        flow.save(field, { [field]: value });
      }}
    >
      <h1>
        <label htmlFor="value">你的{labels[field]}是多少？</label>
      </h1>
      <p className="subtitle">{hint}</p>
      <div className="unit-field">
        <input
          id="value"
          inputMode={field === "age" ? "numeric" : "decimal"}
          autoComplete="off"
          enterKeyHint="next"
          placeholder={example}
          value={text}
          aria-invalid={!!error}
          aria-describedby="limits hint"
          onChange={(e) => {
            flow.clearFieldError();
            edit({ [field]: e.target.value });
          }}
        />
        <span>{unit}</span>
      </div>
      <p id="limits">
        范围 {range}，{field === "age" ? "请填写整数" : "最多 1 位小数"}
      </p>
      <div id="hint" aria-live="polite">
        {bmi !== undefined && (
          <p className="bmi-tip">
            {field === "weightKg" ? "当前" : "目标"} BMI <b>{bmi.toFixed(1)}</b> ·{" "}
            {bmi < 18.5 ? "偏低" : bmi < 25 ? "正常" : bmi < 30 ? "超重" : "肥胖"}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        {field === "targetWeightKg" && error && (
          <button onClick={() => flow.visit("goal")} className="link" type="button">
            修改目标方向
          </button>
        )}
      </div>
      <button className="primary" disabled={invalid}>
        下一步
        <Icon name="arrow" />
      </button>
    </form>
  );
}

function More({ flow, drafts, edit }: PromptProps) {
  const chosen = drafts.focusAreas ?? flow.answers.focusAreas ?? [];
  return (
    <>
      <h1>你想重点关注哪些部位？</h1>
      <p className="subtitle">可多选。没有偏好时，选择最后一项即可。</p>
      <div className="checks">
        {answersSchema.shape.focusAreas.element.options.map((item) => (
          <label key={item}>
            <input
              type="checkbox"
              checked={chosen.includes(item)}
              onChange={(e) => {
                flow.clearFieldError();
                const next = !e.target.checked
                  ? chosen.filter((value) => value !== item)
                  : item === "none"
                    ? [item]
                    : [...chosen.filter((value) => value !== "none"), item];
                edit({ focusAreas: next });
              }}
            />
            <span>{areas[item]}</span>
          </label>
        ))}
      </div>
      <button
        className="primary"
        disabled={!chosen.length}
        onClick={() => {
          const picked = answersSchema.shape.focusAreas.safeParse(chosen);
          if (picked.success) {
            edit({ focusAreas: undefined });
            flow.save("focusAreas", { focusAreas: picked.data });
          }
        }}
      >
        下一步
        <Icon name="arrow" />
      </button>
    </>
  );
}
function Insight({ flow }: { flow: Flow }) {
  const { answers: a, page } = flow;
  const moving = page === "activity";
  const distance = Math.abs(toTenths(a.weightKg ?? 0) - toTenths(a.targetWeightKg ?? 0)) / 10;
  return (
    <section className="insight">
      <span className="symbol">
        <Icon name={moving ? "pulse" : "goal"} size={42} />
      </span>
      {moving && a.activityLevel ? (
        <>
          <h1>活动越多，消耗也越多</h1>
          <p>
            你选择了「{activity[a.activityLevel]}」，{frequency[a.activityLevel]}。我们会先用
            Mifflin-St Jeor 公式估算基础代谢，再结合你的活动水平估算每日总消耗。
          </p>
          <p>接下来，填写几项身体数据。</p>
        </>
      ) : (
        <>
          <h1>{a.goal && goals[a.goal]}，从现在开始</h1>
          <div className="transition">
            <strong>{a.weightKg} kg</strong>
            <Icon name="arrow" size={24} />
            <strong>{a.targetWeightKg} kg</strong>
          </div>
          <p>
            当前体重和目标体重相差 {distance} kg。
            {a.goal === "maintain"
              ? "维持体重以保持当前体重为目标。"
              : "完成最后一道题，就能查看你的测评。"}
          </p>
        </>
      )}
      <button className="primary" onClick={flow.next}>
        继续
        <Icon name="arrow" />
      </button>
    </section>
  );
}

export function Questions({ flow }: { flow: Flow }) {
  const { answers: a, page, fieldError } = flow;
  const current = order.find((key) => key === page);
  const [drafts, setDrafts] = useState<Drafts>({});
  const props = {
    flow,
    drafts,
    edit: (draft: Drafts) => setDrafts((prev) => ({ ...prev, ...draft })),
  };

  function question(key: QuestionKey) {
    if (isNumeric(key)) return <NumericInput {...props} field={key} />;
    return (
      <>
        {fieldError && (
          <p className="error" role="alert">
            {fieldError}
          </p>
        )}
        {key === "sex" && (
          <>
            <h1>你的性别是？</h1>
            <p className="subtitle">性别会影响基础代谢率的估算。</p>
            {answersSchema.shape.sex.options.map((sex) => (
              <Option
                key={sex}
                icon={sex === "other" ? "user" : sex}
                selected={a.sex === sex}
                onClick={() => flow.save(key, { sex })}
              >
                {sexes[sex]}
              </Option>
            ))}
          </>
        )}
        {key === "goal" && (
          <>
            <h1>你的体重目标是什么？</h1>
            <p className="subtitle">选择最符合你当前想法的一项。</p>
            {answersSchema.shape.goal.options.map((goal) => (
              <Option
                key={goal}
                icon={goal}
                selected={a.goal === goal}
                onClick={() => flow.save(key, { goal })}
              >
                {goals[goal]}
              </Option>
            ))}
          </>
        )}
        {key === "activityLevel" && (
          <>
            <h1>你平时多久运动一次？</h1>
            <p className="subtitle">按最近一个月的平均活动情况选择。</p>
            {answersSchema.shape.activityLevel.options.map((level, i) => (
              <Option
                key={level}
                levels={i + 1}
                selected={a.activityLevel === level}
                onClick={() => flow.save(key, { activityLevel: level })}
              >
                {activity[level]}
                <small>{frequency[level]}</small>
              </Option>
            ))}
          </>
        )}
        {key === "focusAreas" && <More {...props} />}
      </>
    );
  }
  return (
    <section className="quiz">
      <Progress flow={flow} />
      <div key={page} className="step">
        {page === "activity" || page === "target" ? (
          <Insight flow={flow} />
        ) : page === "review" ? (
          <>
            <h1>确认你的测评信息</h1>
            <p className="subtitle">点击对应项目即可修改。</p>
            <div className="review-list">
              {order.map((key) => (
                <button key={key} onClick={() => flow.visit(key)}>
                  <span>{labels[key]}</span>
                  <b>{answerLabel(key, a) ?? "未填写"}</b>
                  <Icon name="right" size={16} />
                </button>
              ))}
            </div>
            <button className="primary" onClick={flow.submit} disabled={flow.saving}>
              提交测评
              <Icon name="arrow" />
            </button>
          </>
        ) : current ? (
          question(current)
        ) : null}
      </div>
    </section>
  );
}
