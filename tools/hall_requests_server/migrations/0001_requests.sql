-- ready: 0 while its pictures are still arriving. secret: only its sender has it, to send them with.
CREATE TABLE requests (
  id TEXT PRIMARY KEY, created INTEGER NOT NULL, ready INTEGER NOT NULL DEFAULT 0, secret TEXT NOT NULL, bytes INTEGER NOT NULL, details TEXT NOT NULL
);
CREATE TABLE photos (
  request TEXT NOT NULL, n INTEGER NOT NULL, slot TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL,
  arrived INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (request, n)
);

-- How many came today, from each place (a scrambled address, kept two days at most) and '*' for all.
CREATE TABLE sent (who TEXT NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (who, day));
