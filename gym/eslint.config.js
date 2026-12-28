import js from '@eslint/js'
import hooks from 'eslint-plugin-react-hooks'
import ts from 'typescript-eslint'
export default ts.config(js.configs.recommended, ...ts.configs.recommended, hooks.configs.flat.recommended, { rules: { '@typescript-eslint/no-unused-expressions': ['error', { allowTernary: true, allowShortCircuit: true }], '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }] } })
