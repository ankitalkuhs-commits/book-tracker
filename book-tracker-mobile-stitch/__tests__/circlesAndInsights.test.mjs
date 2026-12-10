// Two defects reported from a real Android device on 2026-12-10, both mobile-only - the web
// already got both right, and these cases pin mobile to the web's behaviour.
//
//  1. Circles: the same circle appeared in "Your Groups" (2 members) AND in "Discover"
//     (1 member). The data was clean - one circle, two active members. useFocusEffect refreshed
//     Mine and Pending but not Discover, so after joining in GroupDetail and coming back,
//     Discover kept its pre-join snapshot.
//  2. Insights: "Projected Finish Dates" listed ~25 books with no date on any of them. The API
//     returns no projections when the reader logged no pages in 30 days; the screen listed every
//     reading book regardless and only drew a date where one existed.
//
// Source assertions from the AST, not render assertions - JSX cannot be run by Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMobile, parseMobileFile, findAll, readRepo } from './_ast.mjs';

const GROUPS = 'src/screens/GroupsScreen.js';
const INSIGHTS = 'src/screens/InsightsScreen.js';

const src = (code, node) => code.slice(node.start, node.end);

function focusEffectCallback(code, ast) {
  const calls = findAll(ast, (n) => n.type === 'CallExpression'
    && n.callee.type === 'Identifier' && n.callee.name === 'useFocusEffect');
  assert.equal(calls.length, 1, `expected exactly one useFocusEffect in ${GROUPS}, found ${calls.length}`);
  const inner = calls[0].arguments[0];
  assert.ok(inner && inner.type === 'CallExpression' && inner.callee.name === 'useCallback',
    'useFocusEffect is not given a useCallback - this check is stale');
  return { fn: inner.arguments[0], deps: inner.arguments[1] };
}

test('the_circles_screen_refreshes_discover_when_it_regains_focus', () => {
  const code = readMobile(GROUPS);
  const ast = parseMobileFile(GROUPS);
  const { fn, deps } = focusEffectCallback(code, ast);
  const body = src(code, fn);

  // all three lists, not just two
  for (const loader of ['loadMine', 'loadPending', 'loadDiscover']) {
    assert.match(body, new RegExp(`\\b${loader}\\(`),
      `${loader} is not called on focus - a circle joined in GroupDetail goes stale in this list`);
  }

  // ...and WITHOUT depending on the search text: with discoverQ in the deps the callback is
  // recreated per keystroke, useFocusEffect re-runs it while focused, and every key fires a
  // discover request - the 350 ms debounce below is bypassed.
  assert.ok(deps && deps.type === 'ArrayExpression', 'useCallback has no dependency array');
  const depNames = deps.elements.map((e) => src(code, e));
  assert.ok(!depNames.includes('discoverQ'),
    `the focus callback depends on discoverQ (${depNames}) - it would fire on every keystroke`);
  assert.match(body, /loadDiscover\(discoverQRef\.current\)/,
    'the focus refresh does not read the current query from the ref');

  // the debounce is still there, so the ref is not compensating for something already removed
  assert.match(code, /setTimeout\(\(\) => loadDiscover\(discoverQ\), 350\)/,
    'the 350 ms search debounce is gone');
});

test('joining_by_invite_code_removes_the_circle_from_discover', () => {
  // That join happens on THIS screen, so no focus event follows it.
  const code = readMobile(GROUPS);
  const m = code.match(/<JoinModal[\s\S]*?onJoined=\{g => \{([\s\S]*?)\}\}/);
  assert.ok(m, 'JoinModal onJoined is not a block handler - this check is stale');
  assert.match(m[1], /setMyGroups\(/, 'a joined circle is no longer added to Your Groups');
  assert.match(m[1], /setDiscover\(prev => prev\.filter\(x => x\.id !== g\.id\)\)/,
    'a circle joined by invite code stays listed in Discover');
});

test('projected_finish_dates_lists_only_books_the_api_projected', () => {
  const code = readMobile(INSIGHTS);

  assert.match(code,
    /const projectedBooks\s*=\s*readingBooks\.filter\(ub => projected\.some\(p => p\.userbook_id === ub\.id\)\);/,
    'projectedBooks is not derived from the API\'s projections');

  // The card must be gated on, and iterate, the projected subset - not every reading book.
  const card = code.slice(code.indexOf("t('insights.projectedFinishDates')") - 400,
                          code.indexOf("t('insights.projectedFinishDates')") + 400);
  assert.ok(card.length > 100, 'the Projected Finish Dates card was not found - this check is stale');
  assert.match(card, /\{projectedBooks\.length > 0 && \(/,
    'the card is gated on something other than projectedBooks - it can show books with no dates');
  assert.match(code, /\{projectedBooks\.map\(ub => \{/,
    'the card iterates something other than projectedBooks');
  assert.doesNotMatch(card, /\{readingBooks\.length > 0 && \(/,
    'the card is gated on readingBooks again - a paused reader sees a dateless list');

  // Pin the platform the fix was copied from, so the two cannot drift apart silently.
  const web = readRepo('book-tracker-frontend-stitch/src/pages/InsightsPage.jsx');
  assert.match(web, /data\.projected_finishes\?\.length > 0 &&/,
    'the web Insights page no longer hides an empty projection list - re-check both platforms');
});
