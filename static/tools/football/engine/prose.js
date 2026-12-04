// prose.js — turns derived plays into play-by-play text.

import * as F from './field.js';
import { FOULS } from './config.js';

const plural = n => (Math.abs(n) === 1 ? '' : 's');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export const who = r => {
  if (!r) return 'Unknown player';
  const hasNum = r.num != null && r.num !== '' && !Number.isNaN(Number(r.num));
  const hasName = !!r.name;
  if (hasNum && hasName) return `#${r.num} ${r.name}`;
  if (hasNum) return `#${r.num}`;
  if (hasName) return r.name;
  return 'Unknown player';
};
export const whoList = rs => (rs && rs.length ? rs.map(who).join(', ') : 'Unknown player');

const gainPhrase = (g, noun) =>
  g > 0 ? `${g} yard ${noun}` : g === 0 ? `${noun} for no gain` : `${noun} for a loss of ${-g} yard${plural(g)}`;

export function situation(cx) {
  const { offense, pos, down, ltg, inches } = cx.st;
  return `${F.spotText(offense, pos, cx.names)}. ${F.downAndDistance(offense, down, pos, ltg, inches)}.`;
}

// After a change of possession, name the team that has the ball: "Pfenex ball on Love Ridden's 38. 1st & 10."
export function takeover(cx) {
  const { offense, pos, down, ltg } = cx.st;
  if (!offense) return '';
  const { side, yd } = F.yardLine(pos);
  const at = !side ? 'midfield' : side === offense ? `its own ${yd}` : `${cx.names[side]}'s ${yd}`;
  return `${cx.names[offense]} ball ${side ? 'on ' : 'at '}${at}. ${F.downAndDistance(offense, down, pos, ltg)}.`;
}
const tackledBy = f => (f.tacklers && f.tacklers.length ? ` (tackled by ${whoList(f.tacklers)})` : '');
const ret = (f, what = 'returned') => f.fairCatch ? `, fair catch by ${who(f.returner)}`
  : `, ${what} by ${who(f.returner)}${f.returnYards > 0 ? ` for ${f.returnYards} yard${plural(f.returnYards)}` : f.returnYards < 0 ? ` for a loss of ${-f.returnYards}` : ' for no gain'}${tackledBy(f)}`;

export const scoreLine = cx => `${cx.names.US} ${cx.st.score.US}, ${cx.names.OPP} ${cx.st.score.OPP}.`;

export function playText(cx, f) {
  const { kind, gain, off } = f;
  const def = F.other(off);
  let team = off;
  let body;
  switch (kind) {
    case 'run':
      body = f.carrier ? `${who(f.carrier)} ${gainPhrase(gain, 'rush')}` : cap(gainPhrase(gain, 'rush'));
      break;
    case 'pass':
      if (f.completed) body = `${who(f.passer)} ${gainPhrase(gain, 'pass')} to ${who(f.receiver)}`;
      else {
        body = `${who(f.passer)} pass incomplete${f.receiver ? ` to ${who(f.receiver)}` : ''}`;
        if (f.pbu) body += `, broken up by ${who(f.pbu)}`;
      }
      if (f.hurry) body += ` (hurried by ${who(f.hurry)})`;
      break;
    case 'sack':
      body = `${who(f.passer)} sacked by ${whoList(f.sackers)} for a loss of ${-gain} yard${plural(gain)}`;
      break;
    case 'tackle':
      team = def;
      body = `${whoList(f.tacklers)} tackle${gain < 0 ? ` for a ${-gain} yard loss` : gain > 0 ? ` after a ${gain} yard gain` : ''}`;
      break;
    case 'kneel': body = `${who(f.carrier)} kneel down`; break;
    case 'spike': body = `${who(f.passer)} spike, ball spiked to stop the clock`; break;
    default: body = kind;
  }
  let extra = '';
  if (cx.prose && cx.prose.showTacklers && kind !== 'tackle' && kind !== 'sack' && f.tacklers && f.tacklers.length) {
    extra += ` (tackled by ${whoList(f.tacklers)})`;
  }
  if (f.fumble) {
    extra += ` FUMBLE by ${who(f.fumble.by)}${f.fumble.forcedBy ? `, forced by ${who(f.fumble.forcedBy)}` : ''}${f.fumble.recoveredBy ? `, recovered by ${who(f.fumble.recoveredBy)}` : ''}.`;
    return `${cx.names[team]} - ${body}, ${situation(cx).replace(/\.$/, '')}.${extra}`;
  }
  return `${cx.names[team]} - ${body}${extra}, ${situation(cx)}`;
}

export function scoreText(cx, f) {
  const { team } = f;
  let body;
  switch (f.type) {
    case 'td_rush':         body = `${who(f.carrier)} ${f.yards} yard rush`; break;
    case 'td_pass':         body = `${who(f.passer)} ${f.yards} yard pass to ${who(f.receiver)}`; break;
    case 'td_kick_return':  body = `${who(f.returner)} ${f.yards} yard kickoff return`; break;
    case 'td_punt_return':  body = `${who(f.returner)} ${f.yards} yard punt return`; break;
    case 'td_int_return':   body = `${who(f.interceptor || f.returner)} ${f.yards} yard interception return`; break;
    case 'td_fumble_return':body = `${who(f.returner)} ${f.yards} yard fumble return`; break;
    case 'td_blocked_return':body = `${who(f.returner)} ${f.yards} yard blocked kick return`; break;
    case 'fg':              body = `${who(f.kicker)} ${f.distance} yard field goal`; break;
    case 'safety':          body = `Safety, ${cx.names[team]} scores 2`; break;
    default:                body = f.type;
  }
  return `${cx.names[team]} - ${body}. ${scoreLine(cx)}`;
}

export function tryText(cx, f) {
  const { team } = f;
  let body;
  switch (f.tryType) {
    case 'kick': body = `${who(f.kicker)} extra point ${f.good ? 'good' : 'failed'}`; break;
    case 'run':  body = `${who(f.carrier)} ${f.good ? 'rush good for 2' : 'rush failed'}`; break;
    case 'pass': body = `${who(f.passer)} pass ${f.good ? 'good for 2' : 'failed'}${f.receiver ? ` to ${who(f.receiver)}` : ''}`; break;
    default:     body = 'try';
  }
  return `${cx.names[team]} - ${body}. ${scoreLine(cx)}`;
}

export function possessionText(cx, f) {
  const team = f.offense;
  const kicking = F.other(team);
  const T = takeover(cx);
  const kicker = f.kicker ? who(f.kicker) + ' ' : '';
  const dist = f.distance ? ` ${f.distance} yards` : '';
  switch (f.reason) {
    case 'kickoff':
    case 'onside':
    case 'free_kick': {
      const what = f.reason === 'onside' ? 'onside kick' : f.reason === 'free_kick' ? 'free kick' : 'kickoff';
      const after = f.touchback ? ', touchback' : f.returner ? ret(f) : f.recoveredBy ? `, recovered by ${who(f.recoveredBy)}` : '';
      return `${cx.names[kicking]} - ${kicker}${what}${dist}${after}. ${T}`;
    }
    case 'punt':
      return `${cx.names[kicking]} - ${kicker}punt${dist}${f.touchback ? ', touchback' : f.returner ? ret(f) : ''}. ${T}`;
    case 'interception': {
      const by = who(f.interceptor || f.passer);
      const r = f.returnYards > 0 ? `, returned ${f.returnYards} yard${plural(f.returnYards)}${tackledBy(f)}` : '';
      return `${cx.names[team]} - ${by} intercepts${f.passer && f.interceptor ? ` ${who(f.passer)}'s pass` : ''}${r}. ${T}`;
    }
    case 'fumble': {
      const lead = f.linked ? 'FUMBLE on the play: ' : '';
      const fum = f.fumbledBy ? `${who(f.fumbledBy)} fumbles` : 'Fumble';
      const rec = f.retained ? `, recovered by ${f.recoveredBy ? who(f.recoveredBy) : cx.names[team]}${f.recoveredBy ? ` (${cx.names[team]} keeps it)` : ''}`
        : `, recovered by ${f.recoveredBy ? `${who(f.recoveredBy)} for ${cx.names[team]}` : cx.names[team]}`;
      const r = !f.retained && f.returnYards > 0 ? `, returned ${f.returnYards} yard${plural(f.returnYards)}${tackledBy(f)}` : '';
      return `${lead}${fum}${f.forcedBy ? `, forced by ${who(f.forcedBy)}` : ''}${rec}${r}. ${T}`;
    }
    case 'downs':
      return `Turnover on downs. ${T}`;
    case 'ot':
      return `Overtime series. ${T}`;
    case 'missed_fg':
      return `${cx.names[kicking]} - ${who(f.kicker)}${f.distance ? ` ${f.distance} yard` : ''} field goal no good. ${T}`;
    case 'blocked_fg':
      return `${cx.names[kicking]} - field goal blocked${f.blockedBy ? ` by ${who(f.blockedBy)}` : ''}${f.recoveredBy ? `, recovered by ${who(f.recoveredBy)}` : ''}. ${T}`;
    case 'blocked_punt':
      return `${cx.names[kicking]} - punt blocked${f.blockedBy ? ` by ${who(f.blockedBy)}` : ''}${f.recoveredBy ? `, recovered by ${who(f.recoveredBy)}` : ''}. ${T}`;
    default:
      return `Change of possession. ${T}`;
  }
}

export function penaltyText(cx, f) {
  const off = f.team === 'BOTH' ? 'both teams' : cx.names[f.team] || f.team;
  const label = (f.foul && FOULS[f.foul] && FOULS[f.foul].label) || 'Penalty';
  const yds = (f.from != null && f.to != null) ? Math.abs(f.to - f.from) : 0;
  const kind = f.offsetting ? 'offsetting' : f.accepted === false ? 'declined' : 'accepted';
  const offender = f.offenders && f.team !== 'BOTH' && f.offenders[f.team] ? ` ${who(f.offenders[f.team])}` : '';
  if (f.offsetting) {
    const us = f.offenders && f.offenders.US ? ` ${who(f.offenders.US)}` : '';
    const op = f.offenders && f.offenders.OPP ? ` ${who(f.offenders.OPP)}` : '';
    return `PENALTY - offsetting fouls (${cx.names.US}${us}, ${cx.names.OPP}${op}), replay the down. ${cap(situation(cx))}`;
  }
  let body = `PENALTY on ${off}${offender}: ${label}`;
  if (!f.offsetting && f.accepted !== false) body += `, ${yds} yard${plural(yds)}`;
  body += `, ${kind}`;
  return `${body}. ${cap(situation(cx))}`;
}

export function timeoutText(cx, t) {
  const left = t.left === 0 ? 'no timeouts left' : `${t.left} timeout${plural(t.left)} left`;
  const live = cx.st.offense && !cx.st.awaitingTry && !cx.st.awaitingPossession;
  return `Timeout, ${cx.names[t.team]} (${left}).${live ? ` ${cap(situation(cx))}` : ''}`;
}

export function bigPlayText(cx, b) {
  return `Big Play: ${b.label}${b.player ? ` by ${who(b.player)}` : ''}${b.note ? ` - ${b.note}` : ''}.`;
}