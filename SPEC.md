# Workout plans as OpenSet 1.4 in YAML

Guide version 1.0.

This guide is not an official part of [OpenSet](https://github.com/getdiby/openset) and is not
affiliated with Diby. OpenSet says what the fields mean. This guide says how to write a plan as YAML,
which extension fields to add, and how to read a file safely.

**MUST** marks a rule that a file or app has to follow. **SHOULD** marks a rule to follow unless you
have a good reason not to.

## The file

- The name ends in `.workoutplan`.
- The text MUST be UTF-8.
- The media type is `application/yaml`.
- The first line SHOULD be this comment:

```yaml
# Workout plan in OpenSet 1.4, written as YAML. Guide: https://github.com/BitForger/openset-yaml
```

JSON is also valid YAML, so a reader SHOULD accept an OpenSet JSON file too.

## Allowed YAML

Plan files use a small part of YAML 1.2. A writer MUST NOT use, and a reader MUST refuse:

- anchors (`&name`) and aliases (`*name`)
- tags (`!name` or `!!str`)
- directives (lines that start with `%`)
- more than one document in a file
- the same key twice in one map
- keys that are not text
- `.inf` and `.nan`
- more than 32 levels of nesting

Writers SHOULD use block style (indented lines, no `[ ]` or `{ }`).

Put quotes around text that looks like something else, such as `"1.4"`, `"10"`, `"true"`, `"no"` or
`"null"`. Without quotes, `openset_version: 1.4` is a number, which is wrong. Also quote text that
contains `: ` or ` #`, or starts with a symbol such as `-`, `[`, `{`, `*`, `&`, `!` or `%`.
For longer notes, use a block:

```yaml
note: |
  Warm up for five minutes first.
  Stop if something hurts.
```

## The document

A plan is an OpenSet `program`:

```yaml
openset_version: "1.4"
type: program
id: 00000000-0000-0000-0000-000000000002
name: Strong Start
x_extensions:
  - x_exercises
phases:
  - name: Strong Start
    workouts:
      - name: Lower Body
        note: Warm up for five minutes first.
        library:
          id: free-exercise-db
        blocks:
          - series:
              - execution_mode: SEQUENTIAL
                exercises:
                  - exercise_id: Barbell_Squat
                    note: Go as low as is comfortable.
                    sets:
                      - dimensions:
                          - reps
                        reps:
                          type: range
                          min: 6
                          max: 10
x_exercises:
  - id: Barbell_Squat
    name: Barbell Squat
```

Writers:

- SHOULD write keys in the order shown.
- SHOULD write one phase, named like the plan. Each training day is one workout in it.
- MUST leave out a day with no exercises. A plan needs at least one day.
- SHOULD leave out empty notes and empty lists.
- SHOULD give the plan a UUID as `id` and keep it, so that receiving the same plan twice can be
  noticed.
- SHOULD name the exercise library the IDs come from in each workout's `library.id`.
- SHOULD write `name` as plain text. OpenSet's schema does not allow a map of languages here.

A reader MUST also accept:

- `type: workout`, which is a plan with one day.
- Several phases. Their workouts follow one another. All blocks and series of a workout are read in
  order.
- A `name` that is a map from language to text, if the app wants to be forgiving. Use the user's
  language, then `en`, then the first entry.

An `id` that is not a UUID SHOULD be turned into the same UUID every time, for example from a SHA-256
of the text. A plan without an `id` gets a new one.

## Sets and targets

Every exercise has at least one set, because OpenSet requires it. A set lists its targets in
`dimensions` and then gives each one.

| Target | Field | Unit |
| --- | --- | --- |
| Repetitions | `reps` | none |
| Time | `duration` | `s` |
| Distance | `distance` | `m` |

Use `fixed` for one number and `range` for two. In a range, `min` MUST be less than `max`.

```yaml
- dimensions:
    - distance
    - duration
  distance:
    type: fixed
    value: 1000
    unit: m
  duration:
    type: range
    min: 300
    max: 360
    unit: s
```

**No target.** Write `type: min` with `value: 1`, on `reps`, or on `duration` or `distance` if that is
what the exercise measures. An exercise without planned sets gets one such set.

```yaml
- dimensions:
    - reps
  reps:
    type: min
    value: 1
```

Writers treat a target of zero as no target.

A reader:

- MUST read `min` with value 1 as no target.
- SHOULD read any other `min` as a fixed target of that number.
- SHOULD read `amrap` or `max` reps as a set to failure with no number.
- SHOULD convert `duration` from `min` or `h` to seconds, and `distance` from `km`, `mi`, `ft` or `yd`
  to meters.
- SHOULD, for a series with `rounds` of type `fixed` where each exercise has one set, repeat that set
  that many times, at most 50.

### Kind of set

A working set carries nothing extra. Other kinds use [`x_set_type`](#x_set_type).

## Supersets and circuits

Order is always kept. Exercises done one after another, finishing all sets of each, go together in a
`SEQUENTIAL` series.

Exercises done in turns go in their own series: `SUPERSET` for two, `CIRCUIT` for three or more.
Two supersets in a row are two series. Give each exercise in such a series the same number of sets,
or the validator warns (`W008`).

```yaml
- execution_mode: SUPERSET
  exercises:
    - exercise_id: Barbell_Bench_Press_-_Medium_Grip
      sets:
        - dimensions:
            - reps
          reps:
            type: fixed
            value: 8
    - exercise_id: Bent_Over_Barbell_Row
      sets:
        - dimensions:
            - reps
          reps:
            type: fixed
            value: 8
```

A reader SHOULD treat any series that is not `SEQUENTIAL` and has two or more exercises as a superset.

## Extension fields

OpenSet lets a file add fields that start with `x_` or `app_`. List the ones a file uses, and only
those, in `x_extensions` at the top. [The schema](schema/extensions.schema.json) describes the two
from this guide.

### `x_exercises`

OpenSet lets an exercise have an `exercise_id` or a `name`, not both. This list, at the top of the
document, gives the names that go with the IDs, so that a reader that does not know an ID can still
show the exercise.

Writers MUST list every exercise used by ID, once each.

```yaml
x_exercises:
  - id: Barbell_Squat
    name: Barbell Squat
  - id: custom.00000000-0000-0000-0000-000000000001
    name: Sled Push
    instructions: Stay low.
    primary_muscles:
      - quadriceps
    equipment: other
    tracking: distanceAndDuration
```

`id` and `name` are always there. An exercise the sender made themselves has an ID that starts with
`custom.`, followed by a UUID. For it, writers also give:

| Field | Values |
| --- | --- |
| `instructions` | text, left out if empty |
| `primary_muscles`, `secondary_muscles` | `abdominals`, `abductors`, `adductors`, `biceps`, `calves`, `chest`, `forearms`, `glutes`, `hamstrings`, `lats`, `lower back`, `middle back`, `neck`, `quadriceps`, `shoulders`, `traps`, `triceps` |
| `equipment` | `barbell`, `dumbbell`, `machine`, `plate-loaded machine`, `cable`, `kettlebells`, `e-z curl bar`, `body only`, `bands`, `medicine ball`, `exercise ball`, `foam roll`, `other` |
| `tracking` | what a set records: `weightAndReps`, `bodyweightReps` (reps, weight optional), `duration`, `distanceAndDuration` |

The muscle and equipment words are those of
[free-exercise-db](https://github.com/yuhonas/free-exercise-db), plus `plate-loaded machine` for a
machine that takes weight plates.

### `x_set_type`

Marks a set that is not a working set. It is on the set, next to `dimensions`, and is not listed in
`dimensions`.

```yaml
x_set_type:
  type: fixed
  value: warm_up
```

`value` is `warm_up`, `drop` (a drop set) or `failure` (a set to failure). It MUST be written as
above. OpenSet's validator refuses plain text such as `x_set_type: warm_up` (error `E015`).

### App fields

An app may add its own fields, named after the app, such as `app_chalk_request`. Other apps ignore
them.

## Things a reader does not know

A reader MUST NOT fail only because a file has something it does not use.

- Ignore unknown `x_` and `app_` fields. An app that writes the file again SHOULD keep them.
- Ignore `load`, `rpe`, `rest_after` and other fields the app does not use.
- Read an unknown `x_set_type` value as a working set.
- Read an unknown equipment as `other`, and leave out unknown muscles.

## Matching exercises

A reader has its own exercise list. For each exercise, try these in order:

1. An `exercise_id` in the app's list, or one that starts with `custom.`.
2. An ID from OpenSet's own library (`library.id` is `openset-default` or missing), matched to the
   app's list with a table.
3. A name that equals one in the app's list, ignoring case and accents. The name comes from the
   exercise or from `x_exercises`.
4. An ID from the library the app's own list comes from (`library.id` names it) that the app doesn't
   know yet. Keep the ID and the name, because a newer version of the app may know it.
5. Otherwise, make a new custom exercise. Use the best name there is. Make its ID `custom.` followed
   by a UUID derived from a SHA-256 of the lowercased name (the ID, if there is no name), so that the
   same exercise gets the same ID next time. Work out what it records from its dimensions.

An entry in `x_exercises` MUST NOT replace one of the app's built-in exercises.

## Privacy

A plan file says what to do, and nothing about the person who sends it.

A writer MUST NOT put these in a file, including in its own app fields:

- weights lifted or suggested
- history, records or anything done in the past
- exercises the sender avoids, or their settings
- dates
- names, accounts, devices or anything else about the sender

A file may say what the plan is made for, such as its goal, its level, the time it takes and the
equipment it needs. That describes the plan, not the sender.

Notes and the instructions of custom exercises are text the sender typed. An app SHOULD tell the
sender that they are part of the file.

## Limits for readers

Treat every file as untrusted. Check the size and the nesting depth before doing anything else with
it. These limits are far above any real plan:

| What | At most |
| --- | --- |
| File size | 1,000,000 bytes |
| Nesting | 32 levels |
| Days | 30 |
| Exercises in a day | 50 |
| Sets in an exercise | 50 |
| Custom exercises | 200 |
| Plan, day and exercise names | 200 characters |
| Notes and instructions | 4,000 characters |
| IDs and other short values | 200 characters |
| Reps | 9,999 |
| Duration | 1,000,000 seconds |
| Distance | 10,000,000 meters |

Characters are counted as Unicode scalar values. Numbers MUST NOT be negative. If a file cannot be
read, say why. For a YAML mistake, name the line.

## Warnings you will see

OpenSet's validator gives these warnings for correct plan files. They are expected.

- `W006`, workout has no `date`. A plan has no dates, on purpose.
- `W009`, unknown extension field. It appears for each set with `x_set_type`.

## A note on `type: workout`

The JSON Schema in the OpenSet repository (checked at commit `c9e0491`) rejects every standalone
`workout` document: it reports `openset_version`, `type` and `blocks` as unknown fields. OpenSet's
text says these documents are valid, and its validator accepts them. Plan files use `program`, so
they are not affected. The checker in [tools](tools) checks a `workout` as a one-day program.

## Versions

This guide has its own version, separate from OpenSet's.

- A reader accepts `openset_version` 1.x, including minor versions newer than 1.4. It refuses 2.0 and
  later and tells the user the file is from a newer version.
- A new minor version of this guide only adds optional things. A change that would make older readers
  get a plan wrong needs a new major version.
