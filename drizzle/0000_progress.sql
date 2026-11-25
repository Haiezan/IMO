CREATE TABLE progress (
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  stamp TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (owner, name)
);
