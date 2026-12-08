import { ArrowRight, Bot as BotIcon, Clock3, MessageSquare, Plus, Sparkles } from 'lucide-react'
import type { AppView, Bot, SessionSummary } from '../domain/types'
import { BotCard } from './BotCard'
import { BotAvatar } from './BotAvatar'

type ConversationHomeProps = {
  bots: Bot[]
  selectedBot: Bot | null
  sessions: Array<{ bot: Bot; session: SessionSummary }>
  onOpenBot: (bot: Bot) => void
  onOpenSession: (bot: Bot, session: SessionSummary) => void
  onNewSession: () => void
  onViewChange: (view: AppView) => void
}

export function ConversationHome({ bots, selectedBot, sessions, onOpenBot, onOpenSession, onNewSession, onViewChange }: ConversationHomeProps) {
  const featured = bots.slice(0, 3)
  return <section className="page-width home-view">
    <div className="home-kicker"><span className="home-kicker-dot" /> YOUR WORKBUDDY SPACE</div>
    <div className="home-hero">
      <div className="home-hero-copy"><h1>把今天的想法，<em>变成下一步。</em></h1><p>从一个 bot 开始，继续真实的 Hermes 会话，把工作留在一个安静、清晰的空间里。</p><div className="home-hero-actions"><button className="primary-action" onClick={onNewSession}><Plus size={16} /> 开始新会话</button><button className="ghost-action" onClick={() => onViewChange('bots')}><BotIcon size={16} /> 浏览 bots</button></div></div>
      <div className="home-hero-orbit"><div className="orbit-ring orbit-ring-one" /><div className="orbit-ring orbit-ring-two" /><div className="orbit-core"><Sparkles size={30} /></div><span className="orbit-label orbit-label-one">Think</span><span className="orbit-label orbit-label-two">Make</span><span className="orbit-label orbit-label-three">Ship</span></div>
    </div>

    <div className="home-section-heading"><div><div className="eyebrow">START WITH A BOT</div><h2>你的工作伙伴</h2></div><button className="text-action" onClick={() => onViewChange('bots')}>查看全部 <ArrowRight size={15} /></button></div>
    <div className="bot-grid home-bot-grid">{featured.map(bot => <BotCard key={bot.id} bot={bot} selected={bot.id === selectedBot?.id} onOpen={() => onOpenBot(bot)} />)}</div>

    <div className="home-section-heading home-recent-heading"><div><div className="eyebrow">CONTINUE WHERE YOU LEFT OFF</div><h2>最近的会话</h2></div><button className="text-action" onClick={() => onViewChange('sessions')}>查看全部 <ArrowRight size={15} /></button></div>
    {sessions.length ? <div className="home-session-list">{sessions.slice(0, 5).map(({ bot, session }) => <button className="recent-card" key={`${bot.id}:${session.id}`} onClick={() => onOpenSession(bot, session)}><BotAvatar bot={bot} showOnline={false} /><span className="recent-copy"><strong>{session.title || '未命名会话'}</strong><small>{bot.name} · {session.preview || `${session.messageCount ?? 0} messages`}</small></span><span className="recent-time"><Clock3 size={14} /> <ArrowRight size={15} /></span></button>)}</div> : <div className="empty-sessions"><MessageSquare size={18} /><span>还没有 session，从一个 bot 开始吧。</span><button className="text-action" onClick={onNewSession}>开始 <ArrowRight size={14} /></button></div>}
  </section>
}
