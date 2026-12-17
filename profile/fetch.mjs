import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const config = JSON.parse(await (await import('node:fs/promises')).readFile('profile/config.json', 'utf8'));
const token = process.env.GITHUB_TOKEN;
const outputPath = 'profile/data/github.json';

if (!token) {
  console.log('GITHUB_TOKEN is not set; profile rendering will use clearly labeled sample data.');
  process.exit(0);
}

const end = new Date();
const start = new Date(end.getTime() - 364 * 24 * 60 * 60 * 1000);
const query = `query ProfileCards($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    repositories(ownerAffiliations: OWNER, first: 100, privacy: PUBLIC, isFork: false, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 20, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

try {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'mogoi-profile-cards'
    },
    body: JSON.stringify({
      query,
      variables: { login: config.username, from: start.toISOString(), to: end.toISOString() }
    })
  });
  const payload = await response.json();
  if (!response.ok || payload.errors?.length || !payload.data?.user) {
    const details = payload.errors?.map((e) => e.message).join('; ') || response.statusText;
    throw new Error(`GitHub GraphQL request failed (${response.status}): ${details}`);
  }

  const user = payload.data.user;
  const repoConnection = user.repositories;
  const contributions = user.contributionsCollection;
  const languageTotals = new Map();
  for (const repo of repoConnection.nodes) {
    for (const edge of repo.languages.edges) {
      const current = languageTotals.get(edge.node.name) ?? { name: edge.node.name, color: edge.node.color, bytes: 0 };
      current.bytes += edge.size;
      if (!current.color && edge.node.color) current.color = edge.node.color;
      languageTotals.set(edge.node.name, current);
    }
  }
  const totalBytes = [...languageTotals.values()].reduce((sum, language) => sum + language.bytes, 0);
  const languages = [...languageTotals.values()]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 8)
    .map((language) => ({ ...language, percent: totalBytes ? language.bytes / totalBytes * 100 : 0 }));
  const contributionDays = contributions.contributionCalendar.weeks.flatMap((week) => week.contributionDays);

  const data = {
    fetchedAt: new Date().toISOString(),
    windowStart: start.toISOString().slice(0, 10),
    windowEnd: end.toISOString().slice(0, 10),
    sample: false,
    commits: contributions.totalCommitContributions,
    pullRequests: contributions.totalPullRequestContributions,
    issues: contributions.totalIssueContributions,
    stars: repoConnection.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0),
    repositories: repoConnection.totalCount,
    contributions: contributions.contributionCalendar.totalContributions,
    contributionDays: contributionDays.map(({ date, contributionCount }) => ({ date, count: contributionCount })),
    languages
  };

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Fetched public GitHub profile data through ${data.windowEnd}.`);
} catch (error) {
  console.error(`${error.message}\nThe renderer will use clearly labeled sample data instead.`);
  process.exit(0);
}
