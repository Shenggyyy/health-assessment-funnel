"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Brand, Icon, Modal } from "./elements";
import { Questions } from "./Questionnaire";
import { Results } from "./Results";
import { useFunnel } from "./useFunnel";
import morning from "./morning.webp";
import "./funnel.css";

function Welcome({ start }: { start: () => void }) {
  return (
    <section className="welcome">
      <Image className="painting" src={morning} alt="" preload unoptimized />
      <div className="intro">
        <h1>
          了解你的身体，
          <br />
          <span>
            找到健康节奏
            <svg viewBox="0 0 300 20" preserveAspectRatio="none" aria-hidden="true">
              <path fill="#f7bf72" d="M1 15Q120 -8 290 7Q303 8 293 12Q173 7 12 19Q-3 20 1 15" />
            </svg>
          </span>
        </h1>
        <p className="lead">
          结合你的身体数据和活动习惯，了解身体质量指数（BMI）、每日热量需求和体重变化趋势。
        </p>
        <ul className="facts">
          <li>
            <Icon name="list" />8 个问题
          </li>
          <li>
            <Icon name="clock" />约 2 分钟
          </li>
          <li>
            <Icon name="user" />
            无需注册
          </li>
        </ul>
        <button className="primary start" onClick={start}>
          开始测评
          <Icon name="arrow" size={23} />
        </button>
        <p className="privacy">
          <Icon name="shield" size={16} />
          只保存答题内容，不收集姓名、手机号或邮箱
        </p>
      </div>
    </section>
  );
}

export default function Home() {
  const flow = useFunnel();
  const [help, setHelp] = useState(false);
  const main = useRef<HTMLElement>(null);
  const { page, error } = flow;
  useEffect(() => {
    if (page !== "welcome") main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page, error]);

  return (
    <div className="funnel" data-page={page}>
      <header className="mast">
        <Brand />
        <button className="help" onClick={() => setHelp(true)}>
          <Icon name="help" size={19} />
          测评说明
        </button>
      </header>
      <main ref={main} tabIndex={-1}>
        {flow.privateMode && (
          <p className="notice">浏览器已限制本地存储，关闭页面后可能无法恢复测评。</p>
        )}
        {flow.saveError && flow.saveError.edit !== page ? (
          <div className="save-error" role="alert">
            <span>{flow.saveError.text}</span>
            <button className="link" onClick={flow.retrySave}>
              {flow.saveError.edit ? "修改答案" : "重试保存"}
            </button>
          </div>
        ) : null}
        {error ? (
          <section className="status">
            <h1>暂时无法加载</h1>
            <p role="alert">{error.text}</p>
            <button className="primary" onClick={flow.retry}>
              重试
            </button>
          </section>
        ) : page === "welcome" ? (
          <Welcome start={flow.next} />
        ) : page === "analysis" || page === "loading" ? (
          <section className="status" role="status">
            <span className="symbol loader">
              <Icon name="pulse" size={42} />
            </span>
            <h1>{page === "analysis" ? "正在分析你的回答" : "正在读取测评"}</h1>
            {page === "analysis" && <p>根据身体数据与活动水平，生成你的测评结果。</p>}
          </section>
        ) : page === "result" && flow.result ? (
          <Results data={flow.result} restart={flow.restart} unlock={flow.unlock} />
        ) : (
          <Questions flow={flow} />
        )}
        {flow.saving && !flow.saveError && (
          <span className="saving" role="status">
            正在保存…
          </span>
        )}
      </main>
      <footer>结果仅供参考，不构成医疗建议。</footer>
      {help && (
        <Modal title="测评说明" close={() => setHelp(false)}>
          <h3>需要填写哪些信息？</h3>
          <p>
            本测评适用于 18–80
            岁的成年人。请准备好以厘米计的身高和以千克计的体重，按最近的实际情况作答。
          </p>
          <h3>可以看到哪些结果？</h3>
          <p>
            提交后可查看
            BMI、分类和体重目标。模拟支付后可查看热量建议与体重预测，不会实际扣款或自动续费。
          </p>
          <h3>如何继续上次测评？</h3>
          <p>作答后会自动保存进度。请用同一设备和浏览器重新打开本页，避免在公共设备上作答。</p>
          <button className="primary" onClick={() => setHelp(false)}>
            知道了
          </button>
        </Modal>
      )}
    </div>
  );
}
