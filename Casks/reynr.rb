cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.9"
  sha256 arm:   "1aaa44c6ba05648b5d827f8dfb6f9adcf8301008b2e2c6e837f370b76b6ea38e",
         intel: "4dc59d4c65bc3136bb6820de2752841aa306af6de2a5b89d1cd69ea9e2575225"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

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
