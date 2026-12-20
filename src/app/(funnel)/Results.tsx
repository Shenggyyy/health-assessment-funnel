import { useState } from "react";
import { Icon, Modal } from "./elements";
import { WeightChart, LockedChart } from "./WeightChart";
import type { Result } from "./api";
import type { FullResponse } from "@/shared/schemas/result";
import { goals } from "./questions";
import { message } from "./useFunnel";

const categories = { underweight: "偏低", normal: "正常", overweight: "超重", obese: "肥胖" };
function day(text: string) {
  const [year, month, date] = text.slice(0, 10).split("-");
  return `${year}年${Number(month)}月${Number(date)}日`;
}
function Plan({ data }: { data: FullResponse }) {
  const plan = data.assessment;
  return (
    <>
      <section className="plan panel">
        <h2>体重预测曲线</h2>
        <WeightChart projection={plan.projection} />
        <dl className="estimates">
          <div>
            <dt>预计目标日期</dt>
            <dd>{day(plan.targetDate)}</dd>
          </div>
          <div>
            <dt>预计用时</dt>
            <dd>{plan.weeksToGoal} 周</dd>
          </div>
          <div>
            <dt>每周变化</dt>
            <dd>约 {plan.weeklyRateKg} kg</dd>
          </div>
        </dl>
      </section>
      <section className="energy panel">
        <h2>每日能量参考</h2>
        <dl>
          <div>
            <dt>每日建议摄入</dt>
            <dd>
              {plan.dailyCalories} <small>kcal</small>
            </dd>
          </div>
          <div>
            <dt>基础代谢（BMR）</dt>
            <dd>
              {plan.bmr} <small>kcal</small>
            </dd>
          </div>
          <div>
            <dt>每日总消耗（TDEE）</dt>
            <dd>
              {plan.tdee} <small>kcal</small>
            </dd>
          </div>
        </dl>
        {plan.goal === "lose" && plan.dailyCalories - (plan.tdee - 500) > 5 && (
          <p className="warning">你的基础消耗较低，减重速度可能慢于预测，建议咨询专业人士。</p>
        )}
      </section>
      <p className="version">
        测评于 {day(plan.computedAt)} · 算法 {plan.algorithmVersion}
        <br />
        会员有效期至 {day(data.subscription.currentPeriodEnd)}（UTC）
      </p>
    </>
  );
}
export function Results({
  data,
  restart,
  unlock,
}: {
  data: Result;
  restart: () => void;
  unlock: () => Promise<void>;
}) {
  const [dialog, setDialog] = useState<"pay" | "restart" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const a = data.assessment;
  async function confirmPayment() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await unlock();
    } catch (cause) {
      setError(message(cause));
      setBusy(false);
    }
  }
  return (
    <section className="report">
      <h1>你的健康测评结果</h1>
      <div className="summary panel">
        <div className="bmi">
          <span>身体质量指数 BMI</span>
          <div>
            <strong>{a.bmi.toFixed(1)}</strong>
            <b>{categories[a.bmiCategory]}</b>
          </div>
        </div>
        <dl>
          <div>
            <dt>当前体重</dt>
            <dd>
              {a.currentWeightKg} <small>kg</small>
            </dd>
          </div>
          <div>
            <dt>目标体重</dt>
            <dd>
              {a.targetWeightKg} <small>kg</small>
            </dd>
          </div>
          <div>
            <dt>测评目标</dt>
            <dd>{goals[a.goal]}</dd>
          </div>
        </dl>
      </div>
      {data.access === "preview" ? (
        <section className="panel preview">
          <h2>
            体重预测曲线 <Icon name="lock" size={18} />
          </h2>
          <div className="placeholder">
            <LockedChart />
            <div>
              <button className="primary" onClick={() => setDialog("pay")}>
                <Icon name="lock" size={18} />
                解锁完整计划
              </button>
            </div>
          </div>
          <p>解锁后查看目标日期、热量建议与每周体重预测。</p>
        </section>
      ) : (
        <Plan data={data} />
      )}
      <button className="link again" onClick={() => setDialog("restart")}>
        <Icon name="refresh" size={17} />
        重新测评
      </button>
      {dialog === "pay" && (
        <Modal title="解锁完整计划" busy={busy} close={() => setDialog(null)}>
          <ul className="features">
            <li>
              <Icon name="calendar" />
              预计达成日期和所需周数
            </li>
            <li>
              <Icon name="pulse" />
              每日建议摄入、基础代谢与总消耗
            </li>
            <li>
              <Icon name="chart" />
              每周变化速度和体重预测曲线
            </li>
          </ul>
          <p>本次为模拟支付，解锁 30 天会员权益。不会实际扣款，也不会自动续费。</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" onClick={confirmPayment} disabled={busy}>
            {busy ? "正在确认支付…" : error ? "重试模拟支付（演示）" : "模拟支付（演示）"}
          </button>
          <button className="link" disabled={busy} onClick={() => setDialog(null)}>
            暂不解锁
          </button>
        </Modal>
      )}
      {dialog === "restart" && (
        <Modal title="确认重新测评？" close={() => setDialog(null)}>
          <p>重新测评会开始一份新的测评。当前测评的结果不会丢失，但本机将不再显示它。</p>
          <p>模拟支付的会员权益只对当前这份测评有效，新测评需要重新模拟支付。</p>
          <button className="primary" onClick={restart}>
            确认重新测评
          </button>
          <button className="link" onClick={() => setDialog(null)}>
            取消
          </button>
        </Modal>
      )}
    </section>
  );
}
