# openset-yaml

How to share a workout plan as [OpenSet](https://github.com/getdiby/openset) 1.4 written in YAML.

**This is not an official OpenSet project and is not affiliated with Diby.** OpenSet itself is defined
as JSON. This guide only adds how to write it as YAML, plus a few extension fields.
OpenSet is made by the OpenSet contributors and is MIT licensed.

- [SPEC.md](SPEC.md): the guide, for app developers and people who edit files by hand
- [schema/extensions.schema.json](schema/extensions.schema.json): JSON Schema for the extension fields
- [examples](examples): four plans you can copy
- [tools](tools): check a file, or convert it to JSON

## A short example

A plan file ends in `.workoutplan`. This one has one day with two sets of squats.

```yaml
# Workout plan in OpenSet 1.4, written as YAML. Guide: https://github.com/BitForger/openset-yaml
openset_version: "1.4"
type: program
id: 7b6f0c52-3f0e-4c3a-9d55-0f7a2b1c4d01
name: First Steps
x_extensions:
  - x_exercises
phases:
  - name: First Steps
    workouts:
      - name: Full Body
        library:
          id: free-exercise-db
        blocks:
          - series:
              - execution_mode: SEQUENTIAL
                exercises:
                  - exercise_id: Bodyweight_Squat
                    sets:
                      - dimensions:
                          - reps
                        reps:
                          type: fixed
                          value: 10
                      - dimensions:
                          - reps
                        reps:
                          type: range
                          min: 8
                          max: 12
x_exercises:
  - id: Bodyweight_Squat
    name: Bodyweight Squat
```

The exercise IDs come from [free-exercise-db](https://github.com/yuhonas/free-exercise-db).

## Check a file

You need Node 18 or newer.

```sh
cd tools
npm ci
node validate.mjs ../examples/*.workoutplan
```

It refuses YAML the guide does not allow, then checks the plan with OpenSet's JSON Schema, with
[`@diby/openset-validator`](https://www.npmjs.com/package/@diby/openset-validator) 1.4.0 and with
this guide's schema. YAML mistakes are shown with their line numbers.

Two warnings are normal: `W006` (no date) and `W009` (extension field). See
[SPEC.md](SPEC.md#warnings-you-will-see).

The checker does not apply the [limits on counts and text lengths](SPEC.md#limits-for-readers) that
an app may apply. It does check the file size and the nesting depth. It shows at most 100 problems of
each kind. It warns about weights, dates and authors, but it cannot tell whether your notes say
something private.

## Convert to JSON

```sh
node to-json.mjs ../examples/minimal.workoutplan            # prints the JSON
node to-json.mjs ../examples/minimal.workoutplan plan.json  # writes a new file
```

The result is ordinary OpenSet JSON. Extension fields are kept.

## Apps that use it

- Chalk, a free workout tracker for iOS.

## License

[MIT](LICENSE). The copy of OpenSet's schema in `tools/vendor` is MIT licensed by the OpenSet
contributors.
