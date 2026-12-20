import { Router } from "express";
import catchAsync from "../../utils/catchAsync";
import { loginController, registerController } from "./auth.controller";

const router = Router();

router.post("/register", catchAsync(registerController));
router.post("/login", catchAsync(loginController));

export const AuthRoutes = router;
