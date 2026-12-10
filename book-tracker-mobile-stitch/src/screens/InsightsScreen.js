import React, { useState, useEffect, useCallback, useContext } from 'react';
import {
  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator, TouchableOpacity, Image, useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { activityAPI, userbooksAPI, profileAPI } from '../services/api';
import { parseDayLabel, daysUntil } from '../services/localDate';
import { PreloadContext } from '../../App';
import { colors, radius, shadow, type } from '../theme';
import AppHeader from '../components/AppHeader';


// ── Helpers ───────────────────────────────────────────────────────────────────
function fmt(n) {
  if (!n && n !== 0) return '—';
  return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
}

function shortMonth(dateStr) {
  if (!dateStr) return '';
  const d = parseDayLabel(dateStr);
  return d ? d.toLocaleDateString('en', { month: 'short' }) : '';
}

function shortDate(dateStr) {
  if (!dateStr) return '';
  const d = parseDayLabel(dateStr);
  return d ? d.toLocaleDateString('en', { month: 'short', day: 'numeric' }) : '';
}

function daysLeft(dateStr) {
  if (!dateStr) return null;
  const n = daysUntil(dateStr);
  return n > 0 ? n : null;
}

// ── Circular progress ring (pure View) ────────────────────────────────────────
function GoalRing({ pct = 0, size = 80, stroke = 9, color = colors.primary, children }) {
  // Two-semicircle technique: clip left/right halves and rotate them
  const r    = size / 2;
  const half = r - stroke / 2;
  const deg  = Math.min(360, (pct / 100) * 360);

  // left half shows 0-180 deg of progress, right half shows 180-360
  const rightDeg = Math.min(180, deg);
  const leftDeg  = Math.max(0, deg - 180);

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Track */}
      <View style={{
        position: 'absolute', width: size, height: size, borderRadius: r,
        borderWidth: stroke, borderColor: colors.surfaceContainerHigh,
      }} />

      {/* Right arc (0-180°) */}
      <View style={{
        position: 'absolute', width: size, height: size,
        overflow: 'hidden', // clip to right half
      }}>
        <View style={{
          position: 'absolute', right: 0, width: r, height: size, overflow: 'hidden',
        }}>
          <View style={{
            position: 'absolute', left: -r, width: size, height: size,
            borderRadius: r, borderWidth: stroke, borderColor: color,
            transform: [{ rotate: `${rightDeg - 180}deg` }],
          }} />
        </View>
      </View>

      {/* Left arc (180-360°) */}
      {leftDeg > 0 && (
        <View style={{ position: 'absolute', width: size, height: size, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: 0, width: r, height: size, overflow: 'hidden' }}>
            <View style={{
              position: 'absolute', right: -r, width: size, height: size,
              borderRadius: r, borderWidth: stroke, borderColor: color,
              transform: [{ rotate: `${leftDeg - 180}deg` }],
            }} />
          </View>
        </View>
      )}

      {/* Center content */}
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        {children}
      </View>
    </View>
  );
}

// ── Bar chart ─────────────────────────────────────────────────────────────────
function BarChart({ data, height = 100, barColor = colors.primary, highlightColor = colors.primaryContainer, highlightIndex }) {
  // width per render, never frozen at import: a module-scope Dimensions.get() is a
  // phone-shaped value that never updates, and is wrong on iPad and after rotation.
  const { width: SCREEN_W } = useWindowDimensions();
  if (!data || data.length === 0) return null;
  const max   = Math.max(...data.map(d => d.value || 0), 1);
  const barW  = Math.max(3, Math.floor((SCREEN_W - 48) / data.length) - 2);

  return (
    <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
      {data.map((d, i) => {
        const h = Math.max(2, Math.round(((d.value || 0) / max) * (height - 4)));
        const isHighlight = i === highlightIndex || d.isToday;
        return (
          <View
            key={i}
            style={{
              width: barW,
              height: h,
              backgroundColor: d.value > 0
                ? (isHighlight ? colors.onSurface : barColor)
                : colors.surfaceContainerHigh,
              borderRadius: 2,
            }}
          />
        );
      })}
    </View>
  );
}

// ── Stat card ─────────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, icon, accent, secondAccent, wide }) {
  return (
    <View style={[styles.statCard, accent && styles.statCardAccent, secondAccent && styles.statCardSecondAccent, wide && styles.statCardWide]}>
      <View style={styles.statCardTop}>
        <Text style={[styles.statLabel, accent && styles.statLabelAccent, secondAccent && styles.statLabelSecondAccent]}>{label.toUpperCase()}</Text>
        <Ionicons name={icon} size={16} color={accent ? colors.onPrimary + 'aa' : secondAccent ? colors.onSecondaryContainer + 'aa' : colors.onSurfaceVariant} />
      </View>
      <Text style={[styles.statValue, accent && styles.statValueAccent, secondAccent && styles.statValueSecondAccent]}>{value ?? '—'}</Text>
      {sub ? <Text style={[styles.statSub, accent && styles.statSubAccent, secondAccent && styles.statSubSecondAccent]}>{sub}</Text> : null}
    </View>
  );
}

// ── Insights Screen ────────────────────────────────────────────────────────────
export default function InsightsScreen({ navigation }) {
  const { t } = useTranslation();
  const preloaded = useContext(PreloadContext);
  const [insights, setInsights]   = useState(preloaded?.insights || null);
  const [activity, setActivity]   = useState(preloaded?.activity || []);
  const [books, setBooks]         = useState(preloaded?.library || []);
  const [user, setUser]           = useState(preloaded?.profile || null);
  const hasPreloaded = !!(preloaded?.insights);
  const [loading, setLoading]     = useState(!hasPreloaded);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [ins, act, bks, usr] = await Promise.allSettled([
        activityAPI.getInsights(),
        activityAPI.getMyActivity(30),
        userbooksAPI.getMyBooks(),
        profileAPI.getMe(),
      ]);
      if (ins.status === 'fulfilled') setInsights(ins.value);
      if (act.status === 'fulfilled') setActivity(act.value || []);
      if (bks.status === 'fulfilled') setBooks(bks.value || []);
      if (usr.status === 'fulfilled') setUser(usr.value);
    } catch { /* ignore */ }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => { load(); }, []);
  // On subsequent focus: silent background refresh — no spinner since data already exists
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) {
    return <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  const streak          = insights?.current_streak     || 0;
  const bestStreak      = insights?.longest_streak     || 0;
  const totalBooks      = insights?.total_books        ?? books.length;
  const finished        = insights?.total_finished     ?? books.filter(b => b.status === 'finished').length;
  const pagesRead       = insights?.total_pages_read   ?? 0;
  const avgRating       = insights?.avg_rating         ?? null;
  const avgPpd          = insights?.avg_pages_per_day  ?? null;
  const yearGoal        = insights?.yearly_goal;
  const projected       = insights?.projected_finishes || [];
  const booksThisYear   = insights?.finished_this_year ?? null;
  const readingBooks    = books.filter(b => b.status === 'reading');
  // Only books the API could actually project. The API returns no projections at all when the
  // reader logged no pages in the last 30 days (its avg_pages_per_day is 0), and this section used
  // to list every reading book anyway and render a date only where one existed - so a reader who
  // had paused got a card titled 'Projected Finish Dates' with ~25 books and no dates on any of
  // them. This is what the web's InsightsPage already does: it maps over projected_finishes.
  const projectedBooks  = readingBooks.filter(ub => projected.some(p => p.userbook_id === ub.id));
  const currentlyReading = readingBooks.length;

  // Monthly chart — last 12 months pages
  const monthly = insights?.monthly_pages || [];

  // 30-day activity bars
  const activityBars = activity.map((d, i) => ({
    value: d.pages_read || 0,
    isToday: i === activity.length - 1,
  }));

  // Yearly goal ring
  let goalPct = 0;
  let goalFinished = 0;
  let goalTarget = 0;
  if (yearGoal) {
    goalFinished = yearGoal.completed ?? 0;
    goalTarget   = yearGoal.goal     || 1;
    goalPct      = Math.min(100, Math.round((goalFinished / goalTarget) * 100));
  }
  const onTrack = yearGoal?.on_track;

  return (
    <View style={styles.container}>
      <AppHeader
        user={user}
        onBellPress={() => navigation?.navigate('Notifications')}
        onAvatarPress={() => navigation?.navigate('Profile')}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} />}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerLabel}>{t('insights.eyebrow')}</Text>
          <Text style={styles.headerTitle}>{t('insights.title')}</Text>
          <Text style={styles.headerSub}>{t('insights.subtitle')}</Text>
        </View>

        {/* ── Stats grid row 1: Total Books | Finished ── */}
        <View style={styles.statsGrid}>
          <StatCard label={t('insights.totalBooks')} value={fmt(totalBooks)} icon="library-outline" />
          <StatCard label={t('insights.finished')}   value={fmt(finished)}   icon="checkmark-circle-outline" accent />
        </View>

        {/* ── Stats grid row 2: Pages Read | Avg Rating ── */}
        <View style={styles.statsGrid}>
          <StatCard label={t('insights.pagesRead')} value={fmt(pagesRead)} icon="book-outline" />
          <StatCard
            label={t('insights.avgRating')}
            value={avgRating ? avgRating.toFixed(1) : '—'}
            sub={!avgRating ? t('insights.rateYourBooks') : undefined}
            icon="star-outline"
            secondAccent
          />
        </View>

        {/* ── Stats grid row 3: Avg Pages/Day | This Year ── */}
        <View style={styles.statsGrid}>
          <StatCard
            label={t('insights.avgPagesPerDay')}
            value={avgPpd ? Math.round(avgPpd).toString() : '—'}
            sub={t('insights.last30Days')}
            icon="trending-up-outline"
          />
          <StatCard
            label={t('insights.thisYear')}
            value={booksThisYear != null ? String(booksThisYear) : fmt(finished)}
            sub={t('insights.booksFinishedInYear', { year: new Date().getFullYear() })}
            icon="calendar-outline"
          />
        </View>

        {/* ── Currently Reading — full width ── */}
        <StatCard
          label={t('insights.currentlyReading')}
          value={String(currentlyReading)}
          sub={t('insights.booksInProgress')}
          icon="reader-outline"
          wide
        />

        {/* ── Reading Streak ── */}
        <View style={styles.card}>
          <Text style={styles.cardEyebrow}>{t('insights.readingStreak')}</Text>
          <View style={styles.streakRow}>
            <View style={styles.streakHalf}>
              <Text style={styles.streakIcon}>🔥</Text>
              <Text style={styles.bigNumber}>{streak}</Text>
              <Text style={styles.streakUnit}>{t('insights.currentStreakDays')}</Text>
            </View>
            <View style={styles.streakDivider} />
            <View style={styles.streakHalf}>
              <Text style={styles.bigNumber}>{bestStreak || 1}</Text>
              <Text style={styles.streakUnit}>{t('insights.longestEverDay')}</Text>
            </View>
          </View>
        </View>

        {/* ── Yearly goal ── */}
        {yearGoal ? (
          <View style={styles.card}>
            <View style={styles.goalHeader}>
              <Text style={styles.cardEyebrow}>{t('insights.yearlyGoal')}</Text>
              <View style={[styles.onTrackBadge, !onTrack && styles.behindBadge]}>
                <Text style={[styles.onTrackText, !onTrack && styles.behindText]}>
                  {onTrack ? t('insights.onTrack') : t('insights.behindPace')}
                </Text>
              </View>
            </View>
            <View style={styles.goalBody}>
              <GoalRing pct={goalPct} size={90} stroke={10} color={onTrack ? colors.primary : colors.secondaryContainer}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.onSurface }}>{goalPct}%</Text>
              </GoalRing>
              <View style={styles.goalText}>
                <Text style={styles.goalBooksNum}>{goalFinished}</Text>
                <Text style={styles.goalBooksOf}>of {goalTarget} books</Text>
                <Text style={styles.goalBooksLeft}>{t('insights.toGo', { remaining: Math.max(0, goalTarget - goalFinished) })}</Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={[styles.card, styles.goalEmpty]}>
            <Ionicons name="flag-outline" size={32} color={colors.outlineVariant} />
            <Text style={styles.cardSub}>{t('insights.setGoalInSettings')}</Text>
          </View>
        )}

        {/* ── Monthly pages chart ── */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('insights.monthlyPagesRead')}</Text>
          {monthly.length > 0 ? (
            <>
              <View style={{ marginTop: 14 }}>
                <BarChart
                  data={monthly.map((m, i) => ({ value: m.pages_read || 0, isToday: i === monthly.length - 1 }))}
                  height={90}
                />
              </View>
              <View style={[styles.chartAxis, { marginTop: 6 }]}>
                <Text style={styles.chartAxisLabel}>{shortMonth(monthly[0]?.month)}</Text>
                <Text style={styles.chartAxisLabel}>{shortMonth(monthly[monthly.length - 1]?.month)}</Text>
              </View>
            </>
          ) : (
            <Text style={[styles.cardSub, { marginTop: 12 }]}>{t('insights.noMonthlyData')}</Text>
          )}
        </View>

        {/* ── Projected finish dates ── */}
        {projectedBooks.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardEyebrow}>{t('insights.projectedFinishDates')}</Text>
            <View style={{ gap: 12, marginTop: 10 }}>
              {projectedBooks.map(ub => {
                const book  = ub.book;
                const cur   = ub.current_page || 0;
                const total = book?.total_pages || 0;
                const pct   = total > 0 ? Math.min(100, Math.round((cur / total) * 100)) : 0;
                const proj  = projected.find(p => p.userbook_id === ub.id);
                const dl    = proj ? daysLeft(proj.projected_finish) : null;
                return (
                  <TouchableOpacity
                    key={ub.id}
                    style={styles.projRow}
                    onPress={() => navigation?.navigate('BookDetail', { userbook: ub, userbookId: ub.id })}
                    activeOpacity={0.8}
                  >
                    {book?.cover_url ? (
                      <Image source={{ uri: book.cover_url }} style={styles.projCover} />
                    ) : (
                      <View style={[styles.projCover, { backgroundColor: colors.surfaceContainerHigh, justifyContent: 'center', alignItems: 'center' }]}>
                        <Ionicons name="book-outline" size={20} color={colors.outline} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.projTitle} numberOfLines={1}>{book?.title || 'Unknown'}</Text>
                      <Text style={styles.projPages}>{cur} / {total || '?'} pages</Text>
                      <View style={styles.projProgress}>
                        <View style={styles.projTrack}>
                          <View style={[styles.projFill, { width: `${pct}%` }]} />
                        </View>
                        <Text style={styles.projPct}>{pct}%</Text>
                      </View>
                    </View>
                    {proj?.projected_finish && (
                      <View style={styles.projDate}>
                        <Text style={styles.projDateText}>{shortDate(proj.projected_finish)}</Text>
                        {dl ? <Text style={styles.projDaysLeft}>{t('insights.daysLeft', { count: dl })}</Text> : null}
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        <View style={{ height: 32 }} />
      </ScrollView>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  content:   { padding: 16, gap: 12 },
  centered:  { flex: 1, justifyContent: 'center', alignItems: 'center' },

  header:      { paddingBottom: 4 },
  headerLabel: { ...type.eyebrow, color: colors.secondary, marginBottom: 2 },
  headerTitle: { ...type.headline, color: colors.onSurfaceVariant },
  headerSub:   { ...type.body, color: colors.onSurfaceVariant, marginTop: 2 },

  statsGrid: { flexDirection: 'row', gap: 10 },
  statCard:  {
    flex: 1,
    backgroundColor: colors.surfaceContainerLowest,
    borderRadius: radius.lg, padding: 14, ...shadow.card,
  },
  statCardAccent:       { backgroundColor: colors.primary },
  statCardSecondAccent: { backgroundColor: colors.secondaryContainer },
  statCardWide:         { flex: undefined },
  statCardTop:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  statValue:      { fontFamily: 'NotoSerif_700Bold', fontSize: 24, fontWeight: '700', color: colors.onSurface, lineHeight: 28 },
  statValueAccent:       { color: colors.onPrimary },
  statValueSecondAccent: { color: colors.onSecondaryContainer },
  statLabel:             { ...type.eyebrow, color: colors.onSurfaceVariant },
  statLabelAccent:       { color: colors.onPrimary + 'cc' },
  statLabelSecondAccent: { color: colors.onSecondaryContainer + 'cc' },
  statSub:               { ...type.caption, color: colors.onSurfaceVariant, marginTop: 3 },
  statSubAccent:         { color: colors.onPrimary + 'aa' },
  statSubSecondAccent:   { color: colors.onSecondaryContainer + 'aa' },

  card:         { backgroundColor: colors.surfaceContainerLowest, borderRadius: radius.lg, padding: 16, ...shadow.card },
  cardEyebrow:  { ...type.eyebrow, color: colors.secondary, marginBottom: 10 },
  cardTitle:    { ...type.title, fontFamily: 'NotoSerif_700Bold', color: colors.onSurface },
  cardSub:      { ...type.label, color: colors.onSurfaceVariant, marginTop: 2 },

  // Streak
  streakRow:    { flexDirection: 'row', alignItems: 'flex-start', marginTop: 4 },
  streakHalf:   { flex: 1, alignItems: 'flex-start' },
  streakIcon:   { fontSize: 20, marginBottom: 2 },
  streakDivider:{ width: 1, backgroundColor: colors.outlineVariant, alignSelf: 'stretch', marginHorizontal: 16 },
  streakUnit:   { ...type.label, color: colors.onSurfaceVariant, marginTop: 2 },
  bigNumber:    { fontFamily: 'NotoSerif_700Bold', fontSize: 38, fontWeight: '700', color: colors.onSurface, lineHeight: 44 },

  // Goal
  goalHeader:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  goalBody:     { flexDirection: 'row', alignItems: 'center', gap: 20 },
  goalText:     { flex: 1 },
  goalBooksNum: { fontFamily: 'NotoSerif_700Bold', fontSize: 32, fontWeight: '700', color: colors.primary, lineHeight: 36 },
  goalBooksOf:  { ...type.body, color: colors.onSurfaceVariant, marginTop: 2 },
  goalBooksLeft:{ ...type.label, color: colors.outline, marginTop: 2 },
  onTrackBadge: { backgroundColor: colors.primary + '18', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  onTrackText:  { ...type.label, fontFamily: 'Manrope_700Bold', fontWeight: '700', color: colors.primary },
  behindBadge:  { backgroundColor: colors.secondary + '18' },
  behindText:   { color: colors.secondary },
  goalEmpty:    { alignItems: 'center', gap: 8, paddingVertical: 20 },

  chartAxis:      { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  chartAxisLabel: { fontFamily: 'Manrope_500Medium', fontSize: 10, fontWeight: '500', color: colors.outline },

  // Projected finishes
  projRow:      { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surfaceContainerLow, borderRadius: radius.md, padding: 12 },
  projCover:    { width: 52, height: 78, borderRadius: radius.sm },
  projTitle:    { ...type.body, fontFamily: 'Manrope_700Bold', fontWeight: '700', color: colors.onSurface, marginBottom: 2 },
  projPages:    { ...type.caption, color: colors.onSurfaceVariant, marginBottom: 6 },
  projProgress: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  projTrack:    { flex: 1, height: 4, backgroundColor: colors.surfaceContainerHigh, borderRadius: 2, overflow: 'hidden' },
  projFill:     { height: '100%', backgroundColor: colors.primary, borderRadius: 2 },
  projPct:      { ...type.caption, fontFamily: 'Manrope_700Bold', fontWeight: '700', color: colors.primary, width: 30, textAlign: 'right' },
  projDate:     { alignItems: 'flex-end', minWidth: 54 },
  projDateText: { ...type.bodySm, fontFamily: 'Manrope_700Bold', fontWeight: '700', color: colors.secondary },
  projDaysLeft: { ...type.caption, color: colors.onSurfaceVariant, marginTop: 2 },
});
