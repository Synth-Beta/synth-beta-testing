Run from this folder with TypeScript and Node installed:

```
tsc rewindData.ts --target es2020 --module commonjs --strict --outDir .test-build
node test.cjs
```

The data module and quiz scoring tests passed in the authoring environment. The React component has not been compiled against Synth's dependencies or visually tested in a browser; Cursor must run the repository's normal typecheck and build, then perform the integration acceptance tests in README.md.
