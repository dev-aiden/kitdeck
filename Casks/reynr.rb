cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.6.0"
  sha256 arm:   "7c3aeced8dca68d9d93d5a375a502f270b13c54e6871c5e8b0f50bb1785430ef",
         intel: "2042c9bb3b85e3c3a6b479e489b7f229d8f5ca4d9d42328b74990b104b897cf3"

  url "https://github.com/dev-aiden/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
