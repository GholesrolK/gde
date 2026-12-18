/**
 * demo.ts — test file for the herdr changes panel.
 * Watch the right pane as agents edit this file.
 */

/** Return n! (factorial, iterative). */
export function factorial(n: number): number {
	let r = 1;
	for (let i = 2; i <= n; i++) r *= i;
	return r;
}

/** Return the nth Fibonacci number (iterative). */
export function fib(n: number): number {
	let a = 0,
		b = 1;
	for (let i = 0; i < n; i++) [a, b] = [b, a + b];
	return a;
}

/** Return gcd(a, b) (greatest common divisor, iterative Euclidean algorithm). */
export function gcd(a: number, b: number): number {
	while (b !== 0) [a, b] = [b, a % b];
	return a;
}