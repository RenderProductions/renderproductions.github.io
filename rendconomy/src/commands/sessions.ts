// Who answers each kind of session: button presses, and typed answers where the kind takes them.
import { CATCHUP_KIND, onCatchupButton } from './room';
import type { Session } from '../core/sessions';
import { onLeasesButton } from './property';
import { onCrewButton } from './crews';
import { onPetButton } from './pets';
import { onBondsButton } from './bonds';
import { onSuggestButton } from './suggestions';
import { onContractsButton, onFoundFormButton, onPanelButton } from './companies';
import { onChartOrderButton } from './market';
import { onGiftNoteButton } from './social';
import { onEightBallButton } from './fun';
import { onPokerButton } from './poker';
import { onTourneyButton } from './tourney';
import * as shift from '../work/shift';
import { PAYSLIP_KIND, onPayslipButton } from '../room/payslip';
import { onWipeButton } from './admin';
import { onAchievementsButton } from './achievements';
import { onLeaderboardButton } from './social';
import { onShopButton, onInvButton } from './shop';
import { casinoHandlers } from './casino';
import { onLoanButton } from './loans';
import { onBrokerButton } from './schemes';
import { onBus } from './extras';
import { onHeistButton } from './heists';
import { onHelpButton } from './general';
import { onHiringButton, onInterviewButton, onJobCardButton, onQuitButton, onStrikeButton } from './work';
import { onRemindButton } from './remind';
import type { Ctx, ReplyObject, SessionReply } from './types';

import { onOddjobButton, onOddjobText } from './connections';
import { onFileButton, onRaceButton } from './city';
import { RUN_KIND, onRunButton } from './runbuttons';
import { onWholesaleButton } from './property';
import { onReelButton, onFihButton } from './fishing';

export interface SessionHandler {
  onButton(ctx: Ctx, s: Session<any>, value: string): SessionReply;
  /** Typed answers in the session's channel (optional). Return null to ignore the message. */
  onText?(ctx: Ctx, s: Session<any>, text: string): ReplyObject | null;
}

export const handlers: Record<string, SessionHandler> = {
  [shift.KIND]: { onButton: shift.onButton, onText: shift.onText },
  [shift.LATE_KIND]: { onButton: shift.onLateButton as SessionHandler['onButton'] },
  [PAYSLIP_KIND]: { onButton: onPayslipButton as SessionHandler['onButton'] },
  jobcard: { onButton: onJobCardButton as SessionHandler['onButton'] },
  interview: { onButton: onInterviewButton as SessionHandler['onButton'] },
  hiring: { onButton: onHiringButton as SessionHandler['onButton'] },
  giftnote: { onButton: onGiftNoteButton as SessionHandler['onButton'] },
  '8ball': { onButton: onEightBallButton as SessionHandler['onButton'] },
  race: { onButton: onRaceButton as SessionHandler['onButton'] },
  copanel: { onButton: onPanelButton as SessionHandler['onButton'] },
  poker: { onButton: onPokerButton as SessionHandler['onButton'] },
  tourney: { onButton: onTourneyButton as SessionHandler['onButton'] },
  chartorder: { onButton: onChartOrderButton as SessionHandler['onButton'] },
  foundform: { onButton: onFoundFormButton as SessionHandler['onButton'] },
  suggest: { onButton: onSuggestButton as SessionHandler['onButton'] },
  contracts: { onButton: onContractsButton as SessionHandler['onButton'] },
  bonds: { onButton: onBondsButton as SessionHandler['onButton'] },
  crew: { onButton: onCrewButton as SessionHandler['onButton'] },
  pet: { onButton: onPetButton as SessionHandler['onButton'] },
  leases: { onButton: onLeasesButton as SessionHandler['onButton'] },
  oddjob: { onButton: onOddjobButton as SessionHandler['onButton'], onText: onOddjobText },
  quit: { onButton: onQuitButton },
  strike: { onButton: onStrikeButton },
  wipe: { onButton: onWipeButton },
  leaderboard: { onButton: onLeaderboardButton },
  achievements: { onButton: onAchievementsButton },
  shop: { onButton: onShopButton },
  loan: { onButton: onLoanButton },
  broker: { onButton: onBrokerButton },
  heist: { onButton: onHeistButton },
  help: { onButton: onHelpButton },
  cofile: { onButton: onFileButton as SessionHandler['onButton'] },
  remind: { onButton: onRemindButton as SessionHandler['onButton'] },
  fih: { onButton: onFihButton as SessionHandler['onButton'] },
  inv: { onButton: onInvButton as SessionHandler['onButton'] },
  [RUN_KIND]: { onButton: onRunButton as SessionHandler['onButton'] },
  wholesale: { onButton: onWholesaleButton as SessionHandler['onButton'] },
  reel: { onButton: onReelButton as SessionHandler['onButton'] },
  'casino.bus': { onButton: onBus as SessionHandler['onButton'] },
  ...Object.fromEntries(Object.entries(casinoHandlers).map(([k, fn]) => [k, { onButton: fn as SessionHandler['onButton'] }]))
};
