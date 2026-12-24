// Due dates are saved as midnight UTC of the chosen day, so a task due today
// is only late once that whole day is over.
export const startOfToday = () => {
	const now = new Date();
	return new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
	);
};
